import test from 'node:test';
import assert from 'node:assert/strict';

import {
  combineDateTimeToMs,
  computeReminderTimestamp,
  isValidIsoDate,
  parseDurationToMs,
  parsePriority,
  parseRecurrenceExpression,
  resolveDateToken,
} from '../src/core/utils.js';
import {
  parseAiGeneratedText,
  parseCsvTasks,
  parseJsonTasks,
  parseStructuredText,
} from '../src/core/parsers.js';
import { getBuiltInTemplates, getFormatExample } from '../src/core/templates.js';
import { validateBatch } from '../src/core/validator.js';
import { executeBulkImport, undoBulkImport } from '../src/core/importer.js';

test('utils: validación estricta de fechas, zonas horarias locales y fechas relativas en español', () => {
  assert.equal(isValidIsoDate('2026-12-15'), true);
  assert.equal(isValidIsoDate('2026-02-29'), false);
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(isValidIsoDate('2026-13-01'), false);

  assert.deepEqual(resolveDateToken('hoy', '2026-12-07'), { date: '2026-12-07', valid: true });
  assert.deepEqual(resolveDateToken('mañana', '2026-12-07'), { date: '2026-12-08', valid: true });
  assert.deepEqual(resolveDateToken('pasado', '2026-12-07'), { date: '2026-12-09', valid: true });
  assert.equal(resolveDateToken('31/12/2026', '2026-12-07').date, '2026-12-31');
  assert.equal(resolveDateToken('2026-02-30', '2026-12-07').valid, false);

  // Verificar que combineDateTimeToMs construye hora local exacta sin desfase UTC
  const ts = combineDateTimeToMs('2026-12-15', '09:30');
  const dt = new Date(ts);
  assert.equal(dt.getFullYear(), 2026);
  assert.equal(dt.getMonth(), 11);
  assert.equal(dt.getDate(), 15);
  assert.equal(dt.getHours(), 9);
  assert.equal(dt.getMinutes(), 30);
});

test('utils: duración compacta, prioridad, recordatorio y recurrencia', () => {
  assert.equal(parseDurationToMs('30m'), 30 * 60 * 1000);
  assert.equal(parseDurationToMs('1h30m'), 90 * 60 * 1000);
  assert.equal(parseDurationToMs('1h 30m'), 90 * 60 * 1000);
  assert.equal(parseDurationToMs('1.5h'), 90 * 60 * 1000);
  assert.equal(parseDurationToMs('1,5h'), 90 * 60 * 1000);
  assert.equal(parseDurationToMs('invalido'), null);

  assert.equal(parsePriority('p1'), 3);
  assert.equal(parsePriority('Alta'), 3);
  assert.equal(parsePriority('p2'), 2);
  assert.equal(parsePriority('Media'), 2);
  assert.equal(parsePriority('p3'), 1);
  assert.equal(parsePriority('Baja'), 1);
  assert.equal(parsePriority('ninguna'), null);

  const dueMs = combineDateTimeToMs('2026-12-10', '09:30');
  const rem = computeReminderTimestamp('15m', '2026-12-10', '09:30');
  assert.equal(rem.valid, true);
  assert.equal(rem.timestamp, dueMs - 15 * 60 * 1000);

  const remNoTime = computeReminderTimestamp('15m', '2026-12-10', '');
  assert.equal(remNoTime.valid, false);

  const rep = parseRecurrenceExpression('cada 2 semanas lun,mie,vie', '2027-06-30');
  assert.equal(rep.quickSetting, 'CUSTOM');
  assert.equal(rep.repeatCycle, 'WEEKLY');
  assert.equal(rep.repeatEvery, 2);
  assert.equal(rep.monday, true);
  assert.equal(rep.wednesday, true);
  assert.equal(rep.friday, true);
  assert.equal(rep.repeatUntilDay, '2027-06-30');
});

test('parsers: texto estructurado completo + rechazo de nivel 3', () => {
  const text = [
    '[Trabajo]',
    '- Preparar informe Q4 p1 #finanzas #urgente @2026-12-10 09:30 !2026-12-12 18:00 recordar:15m alarma-limite:1h ~1h30m repetir:mensual hasta:2027-12-31 ((Validar con dirección))',
    '  - Exportar tablas ~25m ((En formato XLSX))',
    '    - Tercer nivel no permitido',
  ].join('\n');

  const res = parseStructuredText(text, { todayStr: '2026-12-07' });
  assert.equal(res.tasks.length, 1);
  assert.equal(res.globalErrors.length, 1);
  assert.match(res.globalErrors[0].message, /máximo 2 niveles/i);

  const t = res.tasks[0];
  assert.equal(t.title, 'Preparar informe Q4');
  assert.equal(t.projectName, 'Trabajo');
  assert.equal(t.priority, 3);
  assert.equal(t.timeEstimateMs, 90 * 60 * 1000);
  assert.equal(t.subtasks.length, 1);
});

test('parsers: texto generado por IA (Markdown ChatGPT/Gemini/Claude)', () => {
  const aiText = getFormatExample('ai', '2026-12-07');
  const res = parseAiGeneratedText(aiText, { todayStr: '2026-12-07' });
  assert.equal(res.globalErrors.length, 0);
  assert.equal(res.tasks.length, 3);
  assert.equal(res.tasks[0].projectName, 'Plan de Lanzamiento Q4');
  assert.equal(res.tasks[0].priority, 3);
  assert.equal(res.tasks[0].dueDate, '2026-12-08');
  assert.equal(res.tasks[0].dueTime, '10:00');
  assert.equal(res.tasks[0].deadlineDate, '2026-12-10');
  assert.equal(res.tasks[0].subtasks.length, 2);
  assert.match(res.tasks[0].subtasks[1].notes || res.tasks[0].notes, /barra inferior fija/i);
  assert.equal(res.tasks[1].priority, 2);
  assert.equal(res.tasks[1].timeEstimateMs, 45 * 60 * 1000);
  assert.equal(res.tasks[2].repeat.quickSetting, 'WEEKLY_CURRENT_WEEKDAY');
});

test('templates: las 4 plantillas integradas (materia, examen, proyecto, certificación) validan sin errores', () => {
  const templates = getBuiltInTemplates('2026-12-07');
  assert.equal(templates.length, 4);
  for (const tpl of templates) {
    const parsed = parseStructuredText(tpl.content, { todayStr: '2026-12-07' });
    assert.equal(parsed.globalErrors.length, 0, `Template ${tpl.id} no debe tener errores globales`);
    const val = validateBatch(parsed.tasks, {
      todayStr: '2026-12-07',
      autoCreateProjects: true,
      autoCreateTags: true,
      globalErrors: parsed.globalErrors,
    });
    assert.equal(val.summary.blockingErrorsCount, 0, `Template ${tpl.id} no debe tener errores de validación`);
    assert.ok(val.summary.selectedTasks >= 3, `Template ${tpl.id} debe incluir al menos 3 tareas principales`);
  }
});

test('parsers: CSV y JSON completos', () => {
  const csvRes = parseCsvTasks(getFormatExample('csv', '2026-12-07'), { todayStr: '2026-12-07' });
  assert.equal(csvRes.globalErrors.length, 0);
  assert.equal(csvRes.tasks.length, 2);
  assert.equal(csvRes.tasks[0].subtasks.length, 2);

  const jsonRes = parseJsonTasks(getFormatExample('json', '2026-12-07'), { todayStr: '2026-12-07' });
  assert.equal(jsonRes.globalErrors.length, 0);
  assert.equal(jsonRes.tasks.length, 2);
  assert.equal(jsonRes.tasks[0].subtasks.length, 2);
});

test('importer: deshacer importación (deleteTask), recuperación ante interrupciones y prevención de duplicados tras sincronizar', async () => {
  const store = new Map();
  let seq = 1;
  const mockApi = {
    async getTasks() {
      return Array.from(store.values());
    },
    async addProject(p) {
      return `proj_${seq++}`;
    },
    async addTag(t) {
      return `tag_${seq++}`;
    },
    async addTask(t) {
      const id = `task_${seq++}`;
      store.set(id, { id, ...t });
      return id;
    },
    async updateTask(id, updates) {
      const cur = store.get(id);
      if (cur) store.set(id, { ...cur, ...updates });
    },
    async deleteTask(id) {
      store.delete(id);
      for (const [k, v] of store.entries()) {
        if (v.parentId === id) store.delete(k);
      }
    },
    async addTaskRepeatCfg(taskId) {
      return `rep_${seq++}`;
    },
  };

  // Pre-poblar una tarea que "llegó por sincronización" justo antes de importar
  store.set('synced_1', { id: 'synced_1', title: 'Tarea sincronizada', projectId: null, parentId: null });

  const { tasks, globalErrors } = parseStructuredText(
    'Tarea sincronizada\nTarea nueva A\n  Subtarea A1\nTarea nueva B',
    { todayStr: '2026-12-07' },
  );

  // Simular que la validación inicial no conocía "Tarea sincronizada"
  const val = validateBatch(tasks, { todayStr: '2026-12-07', existingTasks: [], globalErrors });

  // Importar con checkLiveDuplicates: true -> debe omitir "Tarea sincronizada"
  const rep = await executeBulkImport(mockApi, tasks, val, {
    duplicatePolicy: 'skip',
    checkLiveDuplicates: true,
  });

  assert.equal(rep.success, true);
  assert.equal(rep.createdTasksCount, 2);
  assert.equal(rep.createdSubtasksCount, 1);
  assert.equal(rep.skippedDuplicatesCount, 1);
  assert.equal(rep.createdTaskIds.length, 2);
  assert.equal(store.size, 4); // synced_1 + A + A1 + B

  // Deshacer importación completa -> debe eliminar A, A1 (cascada) y B, dejando solo synced_1
  const undo = await undoBulkImport(mockApi, rep.createdTaskIds);
  assert.equal(undo.deletedCount, 2);
  assert.equal(store.size, 1);
  assert.ok(store.has('synced_1'));

  // Recuperación ante interrupción: omitir el primer draft ya importado
  const resumeRep = await executeBulkImport(mockApi, tasks, val, {
    duplicatePolicy: 'skip',
    checkLiveDuplicates: true,
    alreadyImportedDraftIds: [tasks[1].id], // Tarea nueva A ya importada antes del fallo
  });
  assert.equal(resumeRep.success, true);
  assert.equal(resumeRep.createdTasksCount, 1); // Solo Tarea nueva B
});

test('rendimiento: parseo, validación e importación masiva de 100, 500 y 1000 tareas', async () => {
  for (const count of [100, 500, 1000]) {
    const lines = ['[Rendimiento]'];
    for (let i = 1; i <= count; i += 1) {
      lines.push(`Tarea masiva N${i} p${(i % 3) + 1} #lote @2026-12-15 09:00 recordar:15m ~15m`);
    }
    const t0 = performance.now();
    const parsed = parseStructuredText(lines.join('\n'), { todayStr: '2026-12-07' });
    const val = validateBatch(parsed.tasks, {
      todayStr: '2026-12-07',
      autoCreateProjects: true,
      autoCreateTags: true,
      globalErrors: parsed.globalErrors,
    });
    assert.equal(val.summary.selectedTasks, count);
    assert.equal(val.summary.canImport, true);

    let created = 0;
    let updated = 0;
    const fastMockApi = {
      async addProject() { return 'p_perf'; },
      async addTag() { return 't_perf'; },
      async addTask() { created += 1; return `k_${created}`; },
      async updateTask() { updated += 1; },
    };

    const rep = await executeBulkImport(fastMockApi, parsed.tasks, val, {
      autoCreateProjects: true,
      autoCreateTags: true,
      yieldEvery: 100,
    });
    const elapsedMs = performance.now() - t0;

    assert.equal(rep.success, true);
    assert.equal(rep.createdTasksCount, count);
    assert.equal(updated, count);
    assert.ok(elapsedMs < 5000, `Lote de ${count} tareas tardó demasiado: ${elapsedMs.toFixed(1)} ms`);
  }
});

test('validator v1.1.1: evita contabilizar dos veces el tiempo estimado de tarea principal y subtareas', () => {
  const { tasks, globalErrors } = parseStructuredText(
    [
      '[Trabajo]',
      'Tarea con subtareas estimadas ~1h30m',
      '  Subtarea 1 ~25m',
      '  Subtarea 2 ~15m',
      'Tarea sin subtareas estimadas ~45m',
      '  Subtarea sin estimación',
    ].join('\n'),
    { todayStr: '2026-12-07' },
  );

  const val = validateBatch(tasks, {
    todayStr: '2026-12-07',
    autoCreateProjects: true,
    globalErrors,
  });

  // Tarea 1: 25m + 15m = 40m (NO 1h30m + 40m = 2h10m)
  // Tarea 2: 45m (subtarea sin estimación -> usa estimación del padre)
  // Total exacto: 40m + 45m = 85m
  assert.equal(val.summary.totalEstimateMs, 85 * 60 * 1000);
});

