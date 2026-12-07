/**
 * Ejecutor de importación contra la Plugin API oficial de Super Productivity 20.3.2+.
 *
 * Capacidades reales utilizadas (verificadas en @super-productivity/plugin-api 20.3.2):
 * - PluginAPI.addProject({ title })
 * - PluginAPI.addTag({ title })
 * - PluginAPI.addTask({ title, projectId, tagIds, notes, timeEstimate, dueDay, isDone, parentId, isIgnoreShortSyntax: true })
 * - PluginAPI.updateTask(taskId, { priority, dueDay, dueWithTime, hasPlannedTime, remindAt, deadlineDay, deadlineWithTime, deadlineRemindAt }, { isIgnoreShortSyntax: true })
 * - PluginAPI.addTaskRepeatCfg(taskId, schedule)
 * - PluginAPI.deleteTask(taskId) -> Deshacer importación completa (elimina tarea y subtareas en cascada)
 */

import {
  combineDateTimeToMs,
  computeReminderTimestamp,
  normalizeKey,
} from './utils.js';

function buildTaskExtraUpdates(item) {
  const updates = {};

  if (item.priority === 1 || item.priority === 2 || item.priority === 3) {
    updates.priority = item.priority;
  }

  // Fecha + hora planificada (mutuamente excluyente con dueDay)
  if (item.dueDate && item.dueTime) {
    const dueMs = combineDateTimeToMs(item.dueDate, item.dueTime);
    if (dueMs !== null) {
      updates.dueDay = null;
      updates.dueWithTime = dueMs;
      updates.hasPlannedTime = true;
    }
  }

  // Recordatorio / alarma planificada (remindAt debe ser número positivo, nunca null)
  if (item.reminderSpec && item.reminderSpec !== 'none') {
    const remRes = computeReminderTimestamp(item.reminderSpec, item.dueDate, item.dueTime);
    if (remRes.valid && typeof remRes.timestamp === 'number' && Number.isFinite(remRes.timestamp)) {
      updates.remindAt = remRes.timestamp;
    }
  }

  // Fecha límite (deadlineDay y deadlineWithTime son mutuamente excluyentes)
  if (item.deadlineDate && item.deadlineTime) {
    const dlMs = combineDateTimeToMs(item.deadlineDate, item.deadlineTime);
    if (dlMs !== null) {
      updates.deadlineDay = null;
      updates.deadlineWithTime = dlMs;
    }
  } else if (item.deadlineDate) {
    updates.deadlineDay = item.deadlineDate;
    updates.deadlineWithTime = null;
  }

  // Alarma de fecha límite
  if (item.deadlineReminderSpec && item.deadlineReminderSpec !== 'none') {
    const dlRem = computeReminderTimestamp(
      item.deadlineReminderSpec,
      item.deadlineDate,
      item.deadlineTime,
    );
    if (dlRem.valid && typeof dlRem.timestamp === 'number' && Number.isFinite(dlRem.timestamp)) {
      updates.deadlineRemindAt = dlRem.timestamp;
    }
  }

  return updates;
}

function buildCleanRepeatSchedule(repeat) {
  if (!repeat || repeat.invalid) return null;
  const quickSetting = repeat.quickSetting || 'DAILY';
  const schedule = { quickSetting };

  if (repeat.startDate) schedule.startDate = repeat.startDate;
  if (repeat.repeatUntilDay) schedule.repeatUntilDay = repeat.repeatUntilDay;
  if (typeof repeat.skipOverdue === 'boolean') schedule.skipOverdue = repeat.skipOverdue;
  if (typeof repeat.isPaused === 'boolean') schedule.isPaused = repeat.isPaused;

  if (quickSetting === 'CUSTOM') {
    schedule.repeatCycle = repeat.repeatCycle || 'DAILY';
    schedule.repeatEvery = Number(repeat.repeatEvery) || 1;
    if (typeof repeat.repeatFromCompletionDate === 'boolean') {
      schedule.repeatFromCompletionDate = repeat.repeatFromCompletionDate;
    }
    if (schedule.repeatCycle === 'WEEKLY') {
      for (const day of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']) {
        if (repeat[day]) schedule[day] = true;
      }
    }
  }
  return schedule;
}

function yieldToEventLoop() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Ejecuta la importación masiva en Super Productivity con soporte para:
 * - Grandes volúmenes (100, 500, 1000+ tareas) con yield periódico al event loop.
 * - Checkpoints para recuperación ante interrupciones.
 * - Registro de IDs creados para deshacer la importación completa.
 * - Verificación de duplicados en tiempo real tras sincronizaciones.
 */
export async function executeBulkImport(pluginApi, drafts, validation, options = {}) {
  const {
    autoCreateProjects = false,
    autoCreateTags = false,
    existingProjects = [],
    existingTags = [],
    duplicatePolicy = 'skip',
    checkLiveDuplicates = false,
    alreadyImportedDraftIds = [],
    yieldEvery = 25,
    onProgress = () => {},
    onCheckpoint = () => {},
  } = options;

  const projectByNorm = new Map();
  const projectIdToNorm = new Map();
  for (const p of existingProjects) {
    if (p?.title) {
      const k = normalizeKey(p.title);
      projectByNorm.set(k, p.id);
      projectIdToNorm.set(p.id, k);
    }
  }

  const tagByNorm = new Map();
  for (const t of existingTags) {
    if (t?.title) tagByNorm.set(normalizeKey(t.title), t.id);
  }

  // Opcional: verificar tareas recién sincronizadas justo antes de importar
  const liveExistingComposite = new Set();
  if (checkLiveDuplicates && duplicatePolicy === 'skip' && typeof pluginApi.getTasks === 'function') {
    try {
      const freshTasks = await pluginApi.getTasks();
      for (const t of freshTasks || []) {
        if (!t || t.parentId) continue;
        const pNorm = t.projectId ? (projectIdToNorm.get(t.projectId) || '') : '';
        liveExistingComposite.add(`${pNorm}::${normalizeKey(t.title)}`);
      }
    } catch {
      // Si falla la lectura fresca, continuamos con la validación ya calculada
    }
  }

  const alreadySet = new Set(alreadyImportedDraftIds || []);
  const valMap = new Map(validation.items.map((v) => [v.id, v]));

  const report = {
    success: false,
    createdProjects: [],
    createdTags: [],
    createdTaskIds: [],
    importedDraftIds: [...alreadySet],
    createdTasksCount: 0,
    createdSubtasksCount: 0,
    createdRepeatsCount: 0,
    skippedDuplicatesCount: 0,
    warnings: [],
    failedItem: null,
    errorMessage: null,
  };

  const activeTasks = drafts.filter((t) => {
    const v = valMap.get(t.id);
    if (!t.selected) return false;
    if (alreadySet.has(t.id)) return false;
    if (v?.willSkipAsDuplicate) {
      report.skippedDuplicatesCount += 1;
      return false;
    }
    if (liveExistingComposite.size > 0) {
      const key = `${normalizeKey(t.projectName)}::${normalizeKey(t.title)}`;
      if (liveExistingComposite.has(key)) {
        report.skippedDuplicatesCount += 1;
        return false;
      }
    }
    return true;
  });

  const totalUnits = activeTasks.reduce(
    (acc, t) => acc + 1 + (t.subtasks || []).filter((s) => s.selected).length,
    0,
  );
  let completedUnits = 0;
  let processedSinceYield = 0;

  try {
    // 1. Crear proyectos faltantes
    if (autoCreateProjects) {
      for (const projTitle of validation.summary.newProjects || []) {
        const key = normalizeKey(projTitle);
        if (!projectByNorm.has(key)) {
          const newId = await pluginApi.addProject({ title: projTitle });
          projectByNorm.set(key, newId);
          projectIdToNorm.set(newId, key);
          report.createdProjects.push({ id: newId, title: projTitle });
        }
      }
    }

    // 2. Crear etiquetas faltantes
    if (autoCreateTags) {
      for (const tagTitle of validation.summary.newTags || []) {
        const key = normalizeKey(tagTitle);
        if (!tagByNorm.has(key)) {
          const newId = await pluginApi.addTag({ title: tagTitle });
          tagByNorm.set(key, newId);
          report.createdTags.push({ id: newId, title: tagTitle });
        }
      }
    }

    // 3. Crear tareas principales y subtareas
    for (const task of activeTasks) {
      const projectId = task.projectName
        ? projectByNorm.get(normalizeKey(task.projectName)) || null
        : null;

      const tagIds = [];
      for (const tg of task.tags || []) {
        const tid = tagByNorm.get(normalizeKey(tg));
        if (tid && !tagIds.includes(tid)) tagIds.push(tid);
      }

      const createPayload = {
        title: task.title.trim(),
        projectId,
        tagIds,
        notes: task.notes || '',
        timeEstimate: Number(task.timeEstimateMs) || 0,
        isDone: Boolean(task.isDone),
        dueDay: task.dueDate && !task.dueTime ? task.dueDate : null,
        isIgnoreShortSyntax: true,
      };

      onProgress({
        current: completedUnits,
        total: totalUnits,
        label: `Creando tarea: ${task.title}`,
      });

      let taskId;
      try {
        taskId = await pluginApi.addTask(createPayload);
      } catch (err) {
        report.failedItem = { type: 'task', title: task.title, line: task.sourceLine };
        report.errorMessage = `Error al crear "${task.title}": ${err?.message || String(err)}`;
        onCheckpoint({
          importedDraftIds: report.importedDraftIds,
          createdTaskIds: report.createdTaskIds,
          remainingCount: activeTasks.length - report.createdTasksCount,
        });
        return report;
      }

      report.createdTasksCount += 1;
      report.createdTaskIds.push(taskId);
      report.importedDraftIds.push(task.id);

      // Metadatos avanzados (prioridad, hora, recordatorio, fecha límite, alarma límite)
      const extraUpdates = buildTaskExtraUpdates(task);
      if (Object.keys(extraUpdates).length > 0 && typeof pluginApi.updateTask === 'function') {
        try {
          await pluginApi.updateTask(taskId, extraUpdates, { isIgnoreShortSyntax: true });
        } catch (err) {
          report.warnings.push(
            `Tarea "${task.title}" creada, pero no se pudieron aplicar algunos metadatos avanzados: ${err?.message || String(err)}`,
          );
        }
      }

      // Recurrencia nativa SP 20.3.2+
      if (task.repeat && !task.repeat.invalid) {
        if (typeof pluginApi.addTaskRepeatCfg === 'function') {
          const schedule = buildCleanRepeatSchedule(task.repeat);
          try {
            await pluginApi.addTaskRepeatCfg(taskId, schedule);
            report.createdRepeatsCount += 1;
            // En SP 20.3.2, addTaskRepeatCfg puede restablecer remindAt a AtStart (dueWithTime).
            // Si el usuario eligió un recordatorio personalizado (p. ej. 15m antes), lo restauramos.
            if (
              typeof extraUpdates.remindAt === 'number' &&
              extraUpdates.remindAt !== extraUpdates.dueWithTime &&
              typeof pluginApi.updateTask === 'function'
            ) {
              await pluginApi.updateTask(
                taskId,
                { remindAt: extraUpdates.remindAt },
                { isIgnoreShortSyntax: true },
              );
            }
          } catch (err) {
            report.warnings.push(
              `Tarea "${task.title}" creada, pero falló su recurrencia: ${err?.message || String(err)}`,
            );
          }
        } else {
          report.warnings.push(
            `Tu versión de Super Productivity no expone addTaskRepeatCfg; la recurrencia de "${task.title}" se omitió.`,
          );
        }
      }

      completedUnits += 1;
      processedSinceYield += 1;

      // 4. Subtareas
      const activeSubs = (task.subtasks || []).filter((s) => s.selected);
      for (const sub of activeSubs) {
        const subPayload = {
          title: sub.title.trim(),
          parentId: taskId,
          notes: sub.notes || '',
          timeEstimate: Number(sub.timeEstimateMs) || 0,
          isDone: Boolean(sub.isDone),
          dueDay: sub.dueDate && !sub.dueTime ? sub.dueDate : null,
          isIgnoreShortSyntax: true,
        };

        let subId;
        try {
          subId = await pluginApi.addTask(subPayload);
        } catch (err) {
          report.failedItem = {
            type: 'subtask',
            title: sub.title,
            parentTitle: task.title,
            line: sub.sourceLine,
          };
          report.errorMessage = `Error al crear subtarea "${sub.title}" de "${task.title}": ${err?.message || String(err)}`;
          onCheckpoint({
            importedDraftIds: report.importedDraftIds,
            createdTaskIds: report.createdTaskIds,
            remainingCount: activeTasks.length - report.createdTasksCount,
          });
          return report;
        }

        report.createdSubtasksCount += 1;

        const subExtra = buildTaskExtraUpdates(sub);
        if (Object.keys(subExtra).length > 0 && typeof pluginApi.updateTask === 'function') {
          try {
            await pluginApi.updateTask(subId, subExtra, { isIgnoreShortSyntax: true });
          } catch (err) {
            report.warnings.push(
              `Subtarea "${sub.title}" creada, pero fallaron algunos metadatos avanzados: ${err?.message || String(err)}`,
            );
          }
        }

        completedUnits += 1;
        processedSinceYield += 1;
      }

      onProgress({
        current: completedUnits,
        total: totalUnits,
        label: `Creadas ${report.createdTasksCount} de ${activeTasks.length} tareas…`,
      });

      if (yieldEvery > 0 && processedSinceYield >= yieldEvery) {
        processedSinceYield = 0;
        onCheckpoint({
          importedDraftIds: report.importedDraftIds,
          createdTaskIds: report.createdTaskIds,
          remainingCount: activeTasks.length - report.createdTasksCount,
        });
        await yieldToEventLoop();
      }
    }

    report.success = true;
    return report;
  } catch (err) {
    report.errorMessage = err?.message || String(err);
    return report;
  }
}

/**
 * Deshace una importación completa eliminando las tareas padre creadas
 * (Super Productivity elimina sus subtareas en cascada mediante TaskService.remove).
 */
export async function undoBulkImport(pluginApi, createdTaskIds = [], onProgress = () => {}) {
  const result = {
    deletedCount: 0,
    failedIds: [],
    unsupported: false,
  };

  if (typeof pluginApi?.deleteTask !== 'function') {
    result.unsupported = true;
    return result;
  }

  const total = createdTaskIds.length;
  for (let i = 0; i < total; i += 1) {
    const id = createdTaskIds[i];
    try {
      await pluginApi.deleteTask(id);
      result.deletedCount += 1;
    } catch {
      result.failedIds.push(id);
    }
    onProgress({ current: i + 1, total });
    if ((i + 1) % 25 === 0) {
      await yieldToEventLoop();
    }
  }
  return result;
}
