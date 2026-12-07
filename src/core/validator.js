/**
 * Motor de validación de fechas, errores y detección de duplicados
 * para Bulk Add Tasks Pro (Super Productivity 20.3.2+).
 */

import {
  combineDateTimeToMs,
  computeReminderTimestamp,
  getLocalTodayStr,
  isValidIsoDate,
  isValidTimeStr,
  normalizeKey,
} from './utils.js';

const VALID_QUICK_SETTINGS = new Set([
  'DAILY',
  'WEEKLY_CURRENT_WEEKDAY',
  'MONTHLY_CURRENT_DATE',
  'MONTHLY_FIRST_DAY',
  'MONTHLY_LAST_DAY',
  'MONTHLY_NTH_WEEKDAY',
  'MONDAY_TO_FRIDAY',
  'YEARLY_CURRENT_DATE',
  'CUSTOM',
]);

const VALID_CYCLES = new Set(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']);

/**
 * Valida una tarea o subtarea individual y devuelve { errors: string[], warnings: string[] }.
 */
function validateDateTimeBlock(item, todayStr, isSubtask = false) {
  const errors = [...(item.parseErrors || [])];
  const warnings = [];

  if (!String(item.title ?? '').trim()) {
    errors.push(isSubtask ? 'La subtarea no tiene título.' : 'La tarea no tiene título.');
  }

  // Fecha y hora planificada
  if (item.dueDate && !isValidIsoDate(item.dueDate)) {
    errors.push(`Fecha planificada inválida: "${item.dueDate}". Usa YYYY-MM-DD.`);
  }
  if (item.dueTime && !isValidTimeStr(item.dueTime)) {
    errors.push(`Hora planificada inválida: "${item.dueTime}". Usa HH:MM (24h).`);
  }
  if (item.dueTime && !item.dueDate) {
    errors.push('Se indicó una hora planificada sin fecha planificada.');
  }
  if (item.dueDate && isValidIsoDate(item.dueDate) && item.dueDate < todayStr) {
    warnings.push(`La fecha planificada (${item.dueDate}) está en el pasado.`);
  }

  // Recordatorio / alarma planificada
  if (item.reminderSpec && item.reminderSpec !== 'none') {
    const remRes = computeReminderTimestamp(item.reminderSpec, item.dueDate, item.dueTime);
    if (!remRes.valid) {
      errors.push(remRes.error);
    }
  }

  // Fecha límite
  if (item.deadlineDate && !isValidIsoDate(item.deadlineDate)) {
    errors.push(`Fecha límite inválida: "${item.deadlineDate}". Usa YYYY-MM-DD.`);
  }
  if (item.deadlineTime && !isValidTimeStr(item.deadlineTime)) {
    errors.push(`Hora límite inválida: "${item.deadlineTime}". Usa HH:MM (24h).`);
  }
  if (item.deadlineTime && !item.deadlineDate) {
    errors.push('Se indicó una hora límite sin fecha límite.');
  }
  if (item.deadlineDate && isValidIsoDate(item.deadlineDate) && item.deadlineDate < todayStr) {
    warnings.push(`La fecha límite (${item.deadlineDate}) ya venció.`);
  }

  // Coherencia entre fecha planificada y fecha límite
  if (
    item.dueDate &&
    item.deadlineDate &&
    isValidIsoDate(item.dueDate) &&
    isValidIsoDate(item.deadlineDate)
  ) {
    if (item.deadlineDate < item.dueDate) {
      warnings.push(
        `La fecha límite (${item.deadlineDate}) es anterior a la fecha planificada (${item.dueDate}).`,
      );
    } else if (
      item.deadlineDate === item.dueDate &&
      item.dueTime &&
      item.deadlineTime &&
      isValidTimeStr(item.dueTime) &&
      isValidTimeStr(item.deadlineTime)
    ) {
      const dueMs = combineDateTimeToMs(item.dueDate, item.dueTime);
      const dlMs = combineDateTimeToMs(item.deadlineDate, item.deadlineTime);
      if (dlMs < dueMs) {
        warnings.push('La hora límite es anterior a la hora planificada.');
      }
    }
  }

  // Alarma de fecha límite
  if (item.deadlineReminderSpec && item.deadlineReminderSpec !== 'none') {
    const dlRem = computeReminderTimestamp(
      item.deadlineReminderSpec,
      item.deadlineDate,
      item.deadlineTime,
    );
    if (!dlRem.valid) {
      errors.push(
        dlRem.error.replace('planificada', 'límite'),
      );
    }
  }

  // Tiempo estimado
  if (item.timeEstimateMs < 0 || !Number.isFinite(item.timeEstimateMs)) {
    errors.push('El tiempo estimado debe ser un valor positivo.');
  }

  return { errors, warnings };
}

function validateRepeatConfig(repeat, task, todayStr) {
  const errors = [];
  const warnings = [];
  if (!repeat) return { errors, warnings };

  if (repeat.invalid) {
    errors.push(`Recurrencia no reconocida: "${repeat.raw}".`);
    return { errors, warnings };
  }

  const quick = repeat.quickSetting || 'DAILY';
  if (!VALID_QUICK_SETTINGS.has(quick)) {
    errors.push(`Tipo de recurrencia inválido: "${quick}".`);
  }

  if (quick === 'CUSTOM') {
    if (!VALID_CYCLES.has(repeat.repeatCycle)) {
      errors.push('La recurrencia personalizada requiere un ciclo válido (DAILY, WEEKLY, MONTHLY, YEARLY).');
    }
    const every = Number(repeat.repeatEvery);
    if (!Number.isInteger(every) || every < 1 || every > 1000) {
      errors.push('El intervalo de recurrencia debe ser un entero entre 1 y 1000.');
    }
    if (repeat.repeatCycle === 'WEEKLY') {
      const hasDay =
        repeat.monday ||
        repeat.tuesday ||
        repeat.wednesday ||
        repeat.thursday ||
        repeat.friday ||
        repeat.saturday ||
        repeat.sunday;
      if (!hasDay) {
        errors.push('Una recurrencia semanal personalizada requiere al menos un día de la semana.');
      }
    }
  }

  if (repeat.startDate) {
    if (!isValidIsoDate(repeat.startDate)) {
      errors.push(`Fecha de inicio de recurrencia inválida: "${repeat.startDate}".`);
    } else if (repeat.startDate < todayStr) {
      errors.push(`La fecha de inicio de recurrencia (${repeat.startDate}) no puede ser anterior a hoy (${todayStr}).`);
    } else if (task.dueDate && isValidIsoDate(task.dueDate) && repeat.startDate < task.dueDate) {
      errors.push(`La fecha de inicio de recurrencia (${repeat.startDate}) no puede ser anterior a la fecha planificada (${task.dueDate}).`);
    }
  }

  if (repeat.repeatUntilDay) {
    if (!isValidIsoDate(repeat.repeatUntilDay)) {
      errors.push(`Fecha límite de recurrencia ("hasta") inválida: "${repeat.repeatUntilDay}".`);
    } else if (repeat.repeatUntilDay < todayStr) {
      warnings.push(`La recurrencia finaliza en una fecha pasada (${repeat.repeatUntilDay}).`);
    }
  }

  return { errors, warnings };
}

/**
 * Valida un lote completo de TaskDraft[] contra los datos actuales de Super Productivity.
 *
 * @param {Array} drafts - Lista de TaskDraft
 * @param {Object} context
 * @param {Array} context.projects - Proyectos existentes de SP ({ id, title })
 * @param {Array} context.tags - Etiquetas existentes de SP ({ id, title })
 * @param {Array} context.existingTasks - Tareas existentes de SP ({ id, title, projectId, parentId, isDone })
 * @param {string} context.todayStr - Fecha lógica actual YYYY-MM-DD
 * @param {boolean} context.autoCreateProjects - Si true, proyectos nuevos se crean al importar
 * @param {boolean} context.autoCreateTags - Si true, etiquetas nuevas se crean al importar
 * @param {'skip'|'warn'|'allow'} context.duplicatePolicy - Política de duplicados
 * @param {Array} context.globalErrors - Errores globales del parser
 */
export function validateBatch(drafts, context = {}) {
  const {
    projects = [],
    tags = [],
    existingTasks = [],
    todayStr = getLocalTodayStr(),
    autoCreateProjects = false,
    autoCreateTags = false,
    duplicatePolicy = 'skip',
    globalErrors = [],
  } = context;

  const projectMap = new Map();
  const projectIdToNorm = new Map();
  for (const p of projects) {
    if (p && p.title) {
      const key = normalizeKey(p.title);
      projectMap.set(key, p);
      projectIdToNorm.set(p.id, key);
    }
  }

  const tagMap = new Map();
  for (const t of tags) {
    if (t && t.title) {
      tagMap.set(normalizeKey(t.title), t);
    }
  }

  // Índice de tareas existentes en SP (solo tareas principales no archivadas o todas las recibidas)
  const existingTaskKeys = new Map();
  for (const t of existingTasks) {
    if (!t || t.parentId) continue;
    const normTitle = normalizeKey(t.title);
    const normProj = t.projectId ? (projectIdToNorm.get(t.projectId) || '') : '';
    const composite = `${normProj}::${normTitle}`;
    existingTaskKeys.set(composite, t);
  }

  const seenInBatch = new Set();
  const items = [];
  let totalTasks = 0;
  let totalSubtasks = 0;
  let selectedTasks = 0;
  let selectedSubtasks = 0;
  let blockingErrorsCount = globalErrors.length;
  let warningsCount = 0;
  let duplicatesCount = 0;
  let totalEstimateMs = 0;
  const newProjectsSet = new Set();
  const newTagsSet = new Set();

  for (const task of drafts) {
    totalTasks += 1;
    const { errors, warnings } = validateDateTimeBlock(task, todayStr, false);

    // Prioridad
    if (task.priority !== null && task.priority !== 1 && task.priority !== 2 && task.priority !== 3) {
      errors.push(`Prioridad inválida: "${task.priority}".`);
    }

    // Proyecto
    let resolvedProjectId = null;
    let projectWillBeCreated = false;
    if (task.projectName) {
      const pKey = normalizeKey(task.projectName);
      const existingProj = projectMap.get(pKey);
      if (existingProj) {
        resolvedProjectId = existingProj.id;
      } else if (autoCreateProjects) {
        projectWillBeCreated = true;
        if (task.selected) newProjectsSet.add(task.projectName.trim());
      } else {
        errors.push(
          `El proyecto "${task.projectName}" no existe en Super Productivity (activa "Crear proyectos faltantes" o elige uno existente).`,
        );
      }
    }

    // Etiquetas
    const resolvedTagIds = [];
    const missingTags = [];
    for (const tg of task.tags || []) {
      const tKey = normalizeKey(tg);
      const existingTag = tagMap.get(tKey);
      if (existingTag) {
        if (!resolvedTagIds.includes(existingTag.id)) {
          resolvedTagIds.push(existingTag.id);
        }
      } else if (autoCreateTags) {
        missingTags.push(tg);
        if (task.selected) newTagsSet.add(tg.trim());
      } else {
        errors.push(
          `La etiqueta "#${tg}" no existe en Super Productivity (activa "Crear etiquetas faltantes" o quítala).`,
        );
      }
    }

    // Recurrencia
    const repeatVal = validateRepeatConfig(task.repeat, task, todayStr);
    errors.push(...repeatVal.errors);
    warnings.push(...repeatVal.warnings);

    // Duplicados
    const normTitle = normalizeKey(task.title);
    const normProj = normalizeKey(task.projectName);
    const compositeKey = `${normProj}::${normTitle}`;
    let duplicateType = null; // null | 'existing' | 'batch'
    if (normTitle) {
      if (existingTaskKeys.has(compositeKey)) {
        duplicateType = 'existing';
      } else if (seenInBatch.has(compositeKey)) {
        duplicateType = 'batch';
      }
      seenInBatch.add(compositeKey);
    }

    if (duplicateType) {
      duplicatesCount += 1;
      if (duplicatePolicy === 'warn') {
        warnings.push(
          duplicateType === 'existing'
            ? 'Ya existe una tarea con este título en el mismo proyecto.'
            : 'Título duplicado dentro de este mismo lote de importación.',
        );
      }
    }

    const willSkipAsDuplicate = Boolean(duplicateType && duplicatePolicy === 'skip');
    const isActiveForImport = Boolean(task.selected && !willSkipAsDuplicate);

    // Subtareas
    const subtaskResults = [];
    let taskSubtasksEstimateMs = 0;
    for (const sub of task.subtasks || []) {
      totalSubtasks += 1;
      const subVal = validateDateTimeBlock(sub, todayStr, true);
      if (isActiveForImport && sub.selected) {
        selectedSubtasks += 1;
        taskSubtasksEstimateMs += Number(sub.timeEstimateMs) || 0;
        blockingErrorsCount += subVal.errors.length;
        warningsCount += subVal.warnings.length;
      }
      subtaskResults.push({
        id: sub.id,
        errors: subVal.errors,
        warnings: subVal.warnings,
      });
    }

    if (isActiveForImport) {
      selectedTasks += 1;
      // Evitar doble conteo: en Super Productivity, si las subtareas tienen tiempo estimado,
      // prevalece la suma de subtareas; si no, se usa la estimación de la tarea principal.
      const parentEstMs = Number(task.timeEstimateMs) || 0;
      totalEstimateMs += taskSubtasksEstimateMs > 0 ? taskSubtasksEstimateMs : parentEstMs;
      blockingErrorsCount += errors.length;
      warningsCount += warnings.length;
    }

    items.push({
      id: task.id,
      errors,
      warnings,
      duplicateType,
      willSkipAsDuplicate,
      resolvedProjectId,
      projectWillBeCreated,
      resolvedTagIds,
      missingTags,
      subtasks: subtaskResults,
    });
  }

  return {
    items,
    globalErrors,
    summary: {
      totalTasks,
      totalSubtasks,
      selectedTasks,
      selectedSubtasks,
      blockingErrorsCount,
      warningsCount,
      duplicatesCount,
      totalEstimateMs,
      newProjects: Array.from(newProjectsSet),
      newTags: Array.from(newTagsSet),
      canImport: selectedTasks > 0 && blockingErrorsCount === 0,
    },
  };
}
