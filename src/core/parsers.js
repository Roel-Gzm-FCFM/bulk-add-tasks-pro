/**
 * Parsers unificados para Texto estructurado, CSV y JSON.
 * Todos producen el mismo modelo TaskDraft[] editable.
 */

import {
  createDraftId,
  getLocalTodayStr,
  normalizeKey,
  normalizeTimeStr,
  parseCsvMatrix,
  parseDurationToMs,
  parsePriority,
  parseRecurrenceExpression,
  resolveDateToken,
} from './utils.js';

export function createEmptyTaskDraft(overrides = {}) {
  return {
    id: createDraftId('task'),
    selected: true,
    title: '',
    projectName: '',
    tags: [],
    priority: null, // 1 | 2 | 3 | null
    dueDate: '', // YYYY-MM-DD
    dueTime: '', // HH:MM
    reminderSpec: '', // '', 'at_time', '5m', '15m', '30m', '1h', '1d', o 'YYYY-MM-DD HH:MM'
    deadlineDate: '', // YYYY-MM-DD
    deadlineTime: '', // HH:MM
    deadlineReminderSpec: '', // '', 'at_time', '15m', '1h', '1d', o 'YYYY-MM-DD HH:MM'
    timeEstimateMs: 0,
    estimateRaw: '',
    notes: '',
    repeat: null, // PluginTaskRepeatCfgSchedule | { invalid: true, raw } | null
    isDone: false,
    subtasks: [],
    sourceLine: null,
    parseErrors: [],
    ...overrides,
  };
}

export function createEmptySubtaskDraft(overrides = {}) {
  return {
    id: createDraftId('sub'),
    selected: true,
    title: '',
    dueDate: '',
    dueTime: '',
    reminderSpec: '',
    deadlineDate: '',
    deadlineTime: '',
    deadlineReminderSpec: '',
    timeEstimateMs: 0,
    estimateRaw: '',
    notes: '',
    isDone: false,
    sourceLine: null,
    parseErrors: [],
    ...overrides,
  };
}

function getIndentWidth(line) {
  let width = 0;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === ' ') width += 1;
    else if (line[i] === '\t') width += 2;
    else break;
  }
  return width;
}

/**
 * Extrae metadatos enriquecidos de una línea de texto estructurado:
 * - Viñetas opcionales: `- `, `* `, `• `, `[ ] `, `[x] `
 * - Notas: `((nota aquí))`
 * - Proyecto inline: `+Proyecto` o `+"Proyecto largo"`
 * - Etiquetas: `#etiqueta`
 * - Prioridad: `p1`, `p2`, `p3`, `!alta`, `!media`, `!baja`
 * - Fecha y hora planificada: `@YYYY-MM-DD [HH:MM]`, `@hoy [HH:MM]`, `@mañana [HH:MM]`, `@lunes [HH:MM]`
 * - Fecha límite: `!YYYY-MM-DD [HH:MM]` o `limite:YYYY-MM-DD [HH:MM]`
 * - Recordatorio / alarma: `recordar:15m` / `alarma:1h` / `recordar:YYYY-MM-DD HH:MM`
 * - Alarma de fecha límite: `alarma-limite:1h` / `recordar-limite:1d`
 * - Tiempo estimado: `~30m`, `~1h30m`, o token suelto `30m`, `1.5h`
 * - Recurrencia: `repetir:diaria`, `repetir:laboral`, `repetir:"cada 2 semanas lun,mie"`, `hasta:YYYY-MM-DD`
 */
function parseStructuredLine(rawText, options = {}) {
  const {
    stripBullets = true,
    parseTags = true,
    parseNotes = true,
    todayStr = getLocalTodayStr(),
  } = options;

  let text = rawText.trim();
  const errors = [];
  let isDone = false;

  if (stripBullets) {
    const checkDone = /^(?:[-*•]\s+)?\[[xX]\]\s+/.exec(text);
    if (checkDone) {
      isDone = true;
      text = text.slice(checkDone[0].length);
    } else {
      text = text.replace(/^(?:[-*•]\s+)?\[\s\]\s+/, '');
      text = text.replace(/^[-*•]\s+/, '');
      text = text.replace(/^\d+[.)]\s+/, '');
    }
  }

  // 1. Notas ((...))
  let notes = '';
  if (parseNotes) {
    const noteMatches = [];
    text = text.replace(/\(\(([\s\S]*?)\)\)/g, (_m, inner) => {
      const cleaned = inner.trim();
      if (cleaned) noteMatches.push(cleaned);
      return ' ';
    });
    notes = noteMatches.join('\n');
  }

  // 2. Recurrencia con o sin comillas: repetir:"cada 2 semanas lun,mie" o repetir:diaria
  let repeatRaw = '';
  let repeatUntilDay = '';
  text = text.replace(
    /(?:^|\s)repetir:(?:"([^"]+)"|'([^']+)'|(\S+))/gi,
    (_m, q1, q2, q3) => {
      repeatRaw = (q1 || q2 || q3 || '').trim();
      return ' ';
    },
  );
  text = text.replace(/(?:^|\s)hasta:(\S+)/gi, (_m, val) => {
    const res = resolveDateToken(val, todayStr);
    if (res.valid) repeatUntilDay = res.date;
    else errors.push(`Fecha "hasta" inválida: "${val}"`);
    return ' ';
  });

  // 3. Recordatorio / alarma de fecha límite
  let deadlineReminderSpec = '';
  text = text.replace(
    /(?:^|\s)(?:recordar-limite|alarma-limite):(\d{4}-\d{2}-\d{2}[T\s]\d{1,2}:\d{2}|\S+)/gi,
    (_m, val) => {
      deadlineReminderSpec = val.trim();
      return ' ';
    },
  );

  // 4. Recordatorio / alarma planificada
  let reminderSpec = '';
  text = text.replace(
    /(?:^|\s)(?:recordar|alarma|rem):(\d{4}-\d{2}-\d{2}[T\s]\d{1,2}:\d{2}|\S+)/gi,
    (_m, val) => {
      reminderSpec = val.trim();
      return ' ';
    },
  );

  // 5. Fecha límite: limite:YYYY-MM-DD [HH:MM] o !YYYY-MM-DD [HH:MM] o !hoy / !mañana
  let deadlineDate = '';
  let deadlineTime = '';
  text = text.replace(
    /(?:^|\s)(?:limite:|deadline:|!)(hoy|mañana|manana|pasado|lunes|martes|miercoles|miércoles|jueves|viernes|sabado|sábado|domingo|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})(?:\s+(\d{1,2}:\d{2}))?/gi,
    (_m, dTok, tTok) => {
      const res = resolveDateToken(dTok, todayStr);
      if (res.valid) deadlineDate = res.date;
      else errors.push(`Fecha límite inválida: "${dTok}"`);
      if (tTok) deadlineTime = normalizeTimeStr(tTok);
      return ' ';
    },
  );

  // 6. Fecha y hora planificada: @YYYY-MM-DD [HH:MM] o @hoy / @mañana / @lunes ...
  let dueDate = '';
  let dueTime = '';
  text = text.replace(
    /(?:^|\s)@(hoy|today|mañana|manana|tomorrow|pasado|lunes|martes|miercoles|miércoles|jueves|viernes|sabado|sábado|domingo|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})(?:\s+(\d{1,2}:\d{2}))?/gi,
    (_m, dTok, tTok) => {
      const res = resolveDateToken(dTok, todayStr);
      if (res.valid) dueDate = res.date;
      else errors.push(`Fecha planificada inválida: "${dTok}"`);
      if (tTok) dueTime = normalizeTimeStr(tTok);
      return ' ';
    },
  );

  // 7. Prioridad: p1/p2/p3 o !alta/!media/!baja
  let priority = null;
  text = text.replace(/(?:^|\s)(p[1-3]|!(?:alta|media|baja|high|medium|low))(?=\s|$)/gi, (_m, tok) => {
    const cleanTok = tok.startsWith('!') ? tok.slice(1) : tok;
    const p = parsePriority(cleanTok);
    if (p) priority = p;
    return ' ';
  });

  // 8. Proyecto inline: +"Proyecto" o +Proyecto
  let inlineProject = '';
  text = text.replace(/(?:^|\s)\+(?:"([^"]+)"|'([^']+)'|([^\s#@!]+))/g, (_m, q1, q2, q3) => {
    inlineProject = (q1 || q2 || q3 || '').trim();
    return ' ';
  });

  // 9. Etiquetas: #etiqueta
  const tags = [];
  if (parseTags) {
    text = text.replace(/(?:^|\s)#([^\s#@!]+)/g, (_m, tag) => {
      const cleaned = tag.trim();
      if (cleaned && !tags.some((t) => normalizeKey(t) === normalizeKey(cleaned))) {
        tags.push(cleaned);
      }
      return ' ';
    });
  }

  // 10. Tiempo estimado: ~30m, ~1h30m, o 30m / 1h / 1.5h
  let timeEstimateMs = 0;
  let estimateRaw = '';
  text = text.replace(
    /(?:^|\s)~?(\d+(?:[.,]\d+)?h(?:\s*\d+m)?|\d+(?:[.,]\d+)?m)(?=\s|$)/gi,
    (_m, dur) => {
      const ms = parseDurationToMs(dur);
      if (ms !== null && ms > 0) {
        timeEstimateMs = ms;
        estimateRaw = dur.trim();
        return ' ';
      }
      return _m;
    },
  );

  const repeat = repeatRaw ? parseRecurrenceExpression(repeatRaw, repeatUntilDay || null) : null;
  const title = text.replace(/\s+/g, ' ').trim();

  return {
    title,
    inlineProject,
    tags,
    priority,
    dueDate,
    dueTime,
    reminderSpec,
    deadlineDate,
    deadlineTime,
    deadlineReminderSpec,
    timeEstimateMs,
    estimateRaw,
    notes,
    repeat,
    isDone,
    parseErrors: errors,
  };
}

/**
 * Parsea texto estructurado con encabezados [Proyecto] e indentación para subtareas (máx 2 niveles).
 */
export function parseStructuredText(inputText, options = {}) {
  const {
    defaultProjectName = '',
    defaultTags = [],
    todayStr = getLocalTodayStr(),
    stripBullets = true,
    parseTags = true,
    parseNotes = true,
  } = options;

  const lines = String(inputText ?? '').split(/\r?\n/);
  const tasks = [];
  const globalErrors = [];
  let currentProject = defaultProjectName;
  let currentParent = null;
  let parentIndent = null;
  let childIndent = null;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNum = idx + 1;
    const rawLine = lines[idx];
    const trimmed = rawLine.trim();

    if (!trimmed) continue;

    // Comentarios opcionales con //
    if (trimmed.startsWith('//')) continue;

    // Encabezado de proyecto [Nombre del Proyecto]
    const headingMatch = /^\[([^\]]+)\]$/.exec(trimmed);
    if (headingMatch) {
      currentProject = headingMatch[1].trim();
      currentParent = null;
      parentIndent = null;
      childIndent = null;
      continue;
    }

    const indent = getIndentWidth(rawLine);
    const parsed = parseStructuredLine(trimmed, {
      stripBullets,
      parseTags,
      parseNotes,
      todayStr,
    });

    if (parentIndent === null || indent <= parentIndent) {
      // Tarea principal
      const mergedTags = [...defaultTags];
      for (const tg of parsed.tags) {
        if (!mergedTags.some((t) => normalizeKey(t) === normalizeKey(tg))) {
          mergedTags.push(tg);
        }
      }
      const task = createEmptyTaskDraft({
        title: parsed.title,
        projectName: parsed.inlineProject || currentProject,
        tags: mergedTags,
        priority: parsed.priority,
        dueDate: parsed.dueDate,
        dueTime: parsed.dueTime,
        reminderSpec: parsed.reminderSpec,
        deadlineDate: parsed.deadlineDate,
        deadlineTime: parsed.deadlineTime,
        deadlineReminderSpec: parsed.deadlineReminderSpec,
        timeEstimateMs: parsed.timeEstimateMs,
        estimateRaw: parsed.estimateRaw,
        notes: parsed.notes,
        repeat: parsed.repeat,
        isDone: parsed.isDone,
        sourceLine: lineNum,
        parseErrors: parsed.parseErrors,
      });
      tasks.push(task);
      currentParent = task;
      parentIndent = indent;
      childIndent = null;
    } else if (childIndent === null || indent <= childIndent) {
      // Subtarea (nivel 2)
      const subErrors = [...parsed.parseErrors];
      if (parsed.repeat) {
        subErrors.push('Las subtareas no pueden tener recurrencia en Super Productivity.');
      }
      const sub = createEmptySubtaskDraft({
        title: parsed.title,
        dueDate: parsed.dueDate,
        dueTime: parsed.dueTime,
        reminderSpec: parsed.reminderSpec,
        deadlineDate: parsed.deadlineDate,
        deadlineTime: parsed.deadlineTime,
        deadlineReminderSpec: parsed.deadlineReminderSpec,
        timeEstimateMs: parsed.timeEstimateMs,
        estimateRaw: parsed.estimateRaw,
        notes: parsed.notes,
        isDone: parsed.isDone,
        sourceLine: lineNum,
        parseErrors: subErrors,
      });
      currentParent.subtasks.push(sub);
      childIndent = indent;
    } else {
      // Nivel 3+ no soportado por Super Productivity
      globalErrors.push({
        line: lineNum,
        message: `Línea ${lineNum}: Super Productivity solo admite tareas y subtareas (máximo 2 niveles). Reduce la sangría de "${parsed.title || trimmed}".`,
      });
    }
  }

  return { tasks, globalErrors };
}

/**
 * Parsea CSV a TaskDraft[].
 * Columnas reconocidas (español o inglés, insensible a mayúsculas/acentos):
 * title/titulo, parent/subtarea_de/padre, project/proyecto, tags/etiquetas,
 * priority/prioridad, due_date/fecha, due_time/hora, reminder/recordatorio/alarma,
 * deadline/fecha_limite, deadline_time/hora_limite, deadline_reminder/alarma_limite,
 * estimate/estimacion/tiempo, notes/notas, repeat/recurrencia, repeat_until/repetir_hasta, done/completada
 */
export function parseCsvTasks(csvText, options = {}) {
  const {
    defaultProjectName = '',
    defaultTags = [],
    todayStr = getLocalTodayStr(),
  } = options;

  const matrix = parseCsvMatrix(csvText);
  if (matrix.length === 0) {
    return { tasks: [], globalErrors: [] };
  }

  const headerAliases = {
    title: 'title',
    titulo: 'title',
    tarea: 'title',
    name: 'title',
    nombre: 'title',
    parent: 'parent',
    padre: 'parent',
    subtarea_de: 'parent',
    'subtarea de': 'parent',
    parent_title: 'parent',
    project: 'project',
    proyecto: 'project',
    tags: 'tags',
    etiquetas: 'tags',
    tag: 'tags',
    priority: 'priority',
    prioridad: 'priority',
    due: 'dueDate',
    due_date: 'dueDate',
    dueday: 'dueDate',
    fecha: 'dueDate',
    fecha_planificada: 'dueDate',
    due_time: 'dueTime',
    hora: 'dueTime',
    hora_planificada: 'dueTime',
    reminder: 'reminder',
    recordatorio: 'reminder',
    alarma: 'reminder',
    deadline: 'deadlineDate',
    deadline_date: 'deadlineDate',
    fecha_limite: 'deadlineDate',
    limite: 'deadlineDate',
    deadline_time: 'deadlineTime',
    hora_limite: 'deadlineTime',
    deadline_reminder: 'deadlineReminder',
    alarma_limite: 'deadlineReminder',
    recordatorio_limite: 'deadlineReminder',
    estimate: 'estimate',
    estimacion: 'estimate',
    tiempo: 'estimate',
    time_estimate: 'estimate',
    notes: 'notes',
    notas: 'notes',
    descripcion: 'notes',
    repeat: 'repeat',
    recurrencia: 'repeat',
    repetir: 'repeat',
    repeat_until: 'repeatUntil',
    repetir_hasta: 'repeatUntil',
    hasta: 'repeatUntil',
    done: 'isDone',
    is_done: 'isDone',
    completada: 'isDone',
  };

  const headers = matrix[0].map((h) => headerAliases[normalizeKey(h)] || null);
  const globalErrors = [];

  if (!headers.includes('title')) {
    globalErrors.push({
      line: 1,
      message: 'El CSV debe incluir una columna "titulo" o "title" en la primera fila.',
    });
    return { tasks: [], globalErrors };
  }

  const tasks = [];
  const taskByNormTitle = new Map();

  for (let r = 1; r < matrix.length; r += 1) {
    const lineNum = r + 1;
    const cells = matrix[r];
    const rowObj = {};
    for (let c = 0; c < headers.length; c += 1) {
      if (headers[c]) {
        rowObj[headers[c]] = (cells[c] ?? '').trim();
      }
    }

    const rowErrors = [];
    const title = rowObj.title || '';
    const parentRef = rowObj.parent || '';

    // Fechas
    let dueDate = '';
    if (rowObj.dueDate) {
      const res = resolveDateToken(rowObj.dueDate, todayStr);
      dueDate = res.date;
      if (!res.valid) rowErrors.push(res.error);
    }

    let deadlineDate = '';
    if (rowObj.deadlineDate) {
      const res = resolveDateToken(rowObj.deadlineDate, todayStr);
      deadlineDate = res.date;
      if (!res.valid) rowErrors.push(res.error);
    }

    let repeatUntil = '';
    if (rowObj.repeatUntil) {
      const res = resolveDateToken(rowObj.repeatUntil, todayStr);
      repeatUntil = res.date;
      if (!res.valid) rowErrors.push(`Fecha "repetir_hasta" inválida: "${rowObj.repeatUntil}"`);
    }

    // Estimación
    let timeEstimateMs = 0;
    if (rowObj.estimate) {
      const ms = parseDurationToMs(rowObj.estimate);
      if (ms === null) rowErrors.push(`Tiempo estimado inválido: "${rowObj.estimate}"`);
      else timeEstimateMs = ms;
    }

    // Prioridad
    const prio = parsePriority(rowObj.priority);
    if (prio === undefined) {
      rowErrors.push(`Prioridad no reconocida: "${rowObj.priority}" (usa Alta/Media/Baja o p1/p2/p3).`);
    }

    // Estado completada
    const doneNorm = normalizeKey(rowObj.isDone);
    const isDone = doneNorm === 'true' || doneNorm === '1' || doneNorm === 'si' || doneNorm === 'x';

    // Etiquetas
    const parsedTags = rowObj.tags
      ? rowObj.tags
          .split(/[|,;]+/)
          .map((t) => t.replace(/^#/, '').trim())
          .filter(Boolean)
      : [];

    const repeat = rowObj.repeat ? parseRecurrenceExpression(rowObj.repeat, repeatUntil || null) : null;

    if (parentRef) {
      const parentTask = taskByNormTitle.get(normalizeKey(parentRef));
      if (!parentTask) {
        globalErrors.push({
          line: lineNum,
          message: `Fila ${lineNum}: No se encontró la tarea padre "${parentRef}" para la subtarea "${title}".`,
        });
        continue;
      }
      if (repeat) {
        rowErrors.push('Las subtareas no pueden tener recurrencia en Super Productivity.');
      }
      parentTask.subtasks.push(
        createEmptySubtaskDraft({
          title,
          dueDate,
          dueTime: normalizeTimeStr(rowObj.dueTime),
          reminderSpec: rowObj.reminder || '',
          deadlineDate,
          deadlineTime: normalizeTimeStr(rowObj.deadlineTime),
          deadlineReminderSpec: rowObj.deadlineReminder || '',
          timeEstimateMs,
          estimateRaw: rowObj.estimate || '',
          notes: rowObj.notes || '',
          isDone,
          sourceLine: lineNum,
          parseErrors: rowErrors,
        }),
      );
    } else {
      const mergedTags = [...defaultTags];
      for (const tg of parsedTags) {
        if (!mergedTags.some((t) => normalizeKey(t) === normalizeKey(tg))) {
          mergedTags.push(tg);
        }
      }
      const task = createEmptyTaskDraft({
        title,
        projectName: rowObj.project || defaultProjectName,
        tags: mergedTags,
        priority: prio || null,
        dueDate,
        dueTime: normalizeTimeStr(rowObj.dueTime),
        reminderSpec: rowObj.reminder || '',
        deadlineDate,
        deadlineTime: normalizeTimeStr(rowObj.deadlineTime),
        deadlineReminderSpec: rowObj.deadlineReminder || '',
        timeEstimateMs,
        estimateRaw: rowObj.estimate || '',
        notes: rowObj.notes || '',
        repeat,
        isDone,
        sourceLine: lineNum,
        parseErrors: rowErrors,
      });
      tasks.push(task);
      if (title) {
        taskByNormTitle.set(normalizeKey(title), task);
      }
    }
  }

  return { tasks, globalErrors };
}

/**
 * Parsea JSON (array de tareas o `{ tasks: [...] }`) a TaskDraft[].
 */
export function parseJsonTasks(jsonText, options = {}) {
  const {
    defaultProjectName = '',
    defaultTags = [],
    todayStr = getLocalTodayStr(),
  } = options;

  const clean = String(jsonText ?? '').trim();
  if (!clean) return { tasks: [], globalErrors: [] };

  let parsed;
  try {
    parsed = JSON.parse(clean);
  } catch (err) {
    return {
      tasks: [],
      globalErrors: [{ line: null, message: `JSON inválido: ${err.message}` }],
    };
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.tasks)
      ? parsed.tasks
      : Array.isArray(parsed?.tareas)
        ? parsed.tareas
        : null;

  if (!rawList) {
    return {
      tasks: [],
      globalErrors: [
        {
          line: null,
          message: 'El JSON debe ser un arreglo de tareas [...] o un objeto con la propiedad "tasks" / "tareas".',
        },
      ],
    };
  }

  const tasks = [];
  const globalErrors = [];

  const mapCommonFields = (item, errors) => {
    const title = String(item?.title ?? item?.titulo ?? '').trim();
    const rawDue = item?.dueDate ?? item?.dueDay ?? item?.fecha ?? '';
    let dueDate = '';
    if (rawDue) {
      const res = resolveDateToken(rawDue, todayStr);
      dueDate = res.date;
      if (!res.valid) errors.push(res.error);
    }

    const rawDeadline = item?.deadlineDate ?? item?.deadlineDay ?? item?.deadline ?? item?.fechaLimite ?? '';
    let deadlineDate = '';
    if (rawDeadline) {
      const res = resolveDateToken(rawDeadline, todayStr);
      deadlineDate = res.date;
      if (!res.valid) errors.push(res.error);
    }

    let timeEstimateMs = 0;
    const rawEst = item?.timeEstimateMs ?? item?.timeEstimate ?? item?.estimate ?? item?.estimacion ?? '';
    if (typeof rawEst === 'number') {
      timeEstimateMs = rawEst >= 0 ? Math.round(rawEst) : 0;
    } else if (rawEst) {
      const ms = parseDurationToMs(rawEst);
      if (ms === null) errors.push(`Tiempo estimado inválido: "${rawEst}"`);
      else timeEstimateMs = ms;
    }

    return {
      title,
      dueDate,
      dueTime: normalizeTimeStr(item?.dueTime ?? item?.hora ?? ''),
      reminderSpec: String(item?.reminder ?? item?.recordatorio ?? item?.alarma ?? '').trim(),
      deadlineDate,
      deadlineTime: normalizeTimeStr(item?.deadlineTime ?? item?.horaLimite ?? ''),
      deadlineReminderSpec: String(
        item?.deadlineReminder ?? item?.alarmaLimite ?? item?.recordatorioLimite ?? '',
      ).trim(),
      timeEstimateMs,
      estimateRaw: typeof rawEst === 'string' ? rawEst : '',
      notes: String(item?.notes ?? item?.notas ?? '').trim(),
      isDone: Boolean(item?.isDone ?? item?.done ?? item?.completada ?? false),
    };
  };

  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') {
      globalErrors.push({ line: i + 1, message: `Elemento #${i + 1}: debe ser un objeto JSON.` });
      continue;
    }

    const errors = [];
    const common = mapCommonFields(item, errors);

    const prio = parsePriority(item.priority ?? item.prioridad);
    if (prio === undefined) {
      errors.push(`Prioridad inválida: "${item.priority ?? item.prioridad}"`);
    }

    const rawTags = item.tags ?? item.etiquetas ?? [];
    const parsedTags = Array.isArray(rawTags)
      ? rawTags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean)
      : typeof rawTags === 'string'
        ? rawTags
            .split(/[,|;]+/)
            .map((t) => t.replace(/^#/, '').trim())
            .filter(Boolean)
        : [];
    const mergedTags = [...defaultTags];
    for (const tg of parsedTags) {
      if (!mergedTags.some((t) => normalizeKey(t) === normalizeKey(tg))) {
        mergedTags.push(tg);
      }
    }

    let repeat = null;
    const rawRepeat = item.repeat ?? item.recurrencia ?? null;
    if (typeof rawRepeat === 'string' && rawRepeat.trim()) {
      repeat = parseRecurrenceExpression(rawRepeat, item.repeatUntil ?? item.repetirHasta ?? null);
    } else if (rawRepeat && typeof rawRepeat === 'object') {
      repeat = { ...rawRepeat };
    }

    const rawSubs = item.subtasks ?? item.subtareas ?? [];
    const subtasks = [];
    if (Array.isArray(rawSubs)) {
      for (let s = 0; s < rawSubs.length; s += 1) {
        const subItem = rawSubs[s];
        const subErrors = [];
        if (typeof subItem === 'string') {
          subtasks.push(createEmptySubtaskDraft({ title: subItem.trim(), sourceLine: i + 1 }));
        } else if (subItem && typeof subItem === 'object') {
          if (Array.isArray(subItem.subtasks) && subItem.subtasks.length > 0) {
            subErrors.push('Super Productivity no admite subtareas anidadas (nivel 3).');
          }
          if (subItem.repeat || subItem.recurrencia) {
            subErrors.push('Las subtareas no pueden tener recurrencia.');
          }
          const subCommon = mapCommonFields(subItem, subErrors);
          subtasks.push(
            createEmptySubtaskDraft({
              ...subCommon,
              sourceLine: i + 1,
              parseErrors: subErrors,
            }),
          );
        }
      }
    }

    tasks.push(
      createEmptyTaskDraft({
        ...common,
        projectName: String(item.project ?? item.proyecto ?? defaultProjectName).trim(),
        tags: mergedTags,
        priority: prio || null,
        repeat,
        subtasks,
        sourceLine: i + 1,
        parseErrors: errors,
      }),
    );
  }

  return { tasks, globalErrors };
}

/**
 * Parser inteligente para texto generado por IA (ChatGPT, Gemini, Claude).
 * Entiende encabezados Markdown (## Proyecto), negritas (**Título**),
 * listas numeradas (1. / 1.1.), checklists (- [ ]), metadatos naturales
 * como "(Prioridad: Alta)", "(45 min)", "Fecha: YYYY-MM-DD HH:MM",
 * "Límite: YYYY-MM-DD", "Recordatorio: 15m" y bloques de nota ("> Nota: ...").
 */
export function parseAiGeneratedText(inputText, options = {}) {
  const {
    defaultProjectName = '',
    defaultTags = [],
    todayStr = getLocalTodayStr(),
  } = options;

  const lines = String(inputText ?? '').split(/\r?\n/);
  const tasks = [];
  const globalErrors = [];
  let currentProject = defaultProjectName;
  let currentParent = null;
  let parentIndent = null;

  const stripMarkdownInline = (s) =>
    s
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();

  const extractNaturalMeta = (text) => {
    let clean = text;
    let priority = null;
    let extraDuration = '';

    // (Prioridad: Alta) o [Prioridad: Media] o emojis 🔴/🟠/🔵
    clean = clean.replace(/[\(\[]\s*(?:prioridad|priority)\s*:\s*(alta|media|baja|high|medium|low|p[1-3])\s*[\)\]]/gi, (_m, val) => {
      priority = parsePriority(val);
      return ' ';
    });
    if (/🔴/.test(clean)) {
      priority = priority || 3;
      clean = clean.replace(/🔴/g, ' ');
    } else if (/🟠|🟡/.test(clean)) {
      priority = priority || 2;
      clean = clean.replace(/[🟠🟡]/g, ' ');
    } else if (/🔵|🟢/.test(clean)) {
      priority = priority || 1;
      clean = clean.replace(/[🔵🟢]/g, ' ');
    }

    // Duraciones entre paréntesis: (45 min), (1.5 horas), (2h)
    clean = clean.replace(/\(\s*(\d+(?:[.,]\d+)?\s*(?:h|hr|hrs|hora|horas|m|min|mins|minuto|minutos))\s*\)/gi, (_m, dur) => {
      extraDuration = dur.trim();
      return ' ';
    });

    return { clean: clean.replace(/\s+/g, ' ').trim(), priority, extraDuration };
  };

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNum = idx + 1;
    const rawLine = lines[idx];
    const trimmed = rawLine.trim();

    if (!trimmed || /^---+$/.test(trimmed) || /^```/.test(trimmed)) continue;

    // Encabezado Markdown (# / ## / ###) -> cambia proyecto activo
    const mdHeading = /^#{1,4}\s+(.+)$/.exec(trimmed);
    if (mdHeading) {
      currentProject = stripMarkdownInline(mdHeading[1]).replace(/[:\-–—]+$/, '').trim();
      currentParent = null;
      parentIndent = null;
      continue;
    }

    // Encabezado clásico [Proyecto]
    const bracketHeading = /^\[([^\]]+)\]$/.exec(trimmed);
    if (bracketHeading) {
      currentProject = bracketHeading[1].trim();
      currentParent = null;
      parentIndent = null;
      continue;
    }

    // Bloque cita "> Nota: ..." -> adjuntar nota a la última tarea o subtarea
    if (trimmed.startsWith('>') && currentParent) {
      const noteText = stripMarkdownInline(trimmed.replace(/^>\s*/, '').replace(/^(?:nota|notas|note|descripci[oó]n)\s*:\s*/i, ''));
      if (noteText) {
        const target = currentParent.subtasks.length > 0 && parentIndent !== null && getIndentWidth(rawLine) > parentIndent
          ? currentParent.subtasks[currentParent.subtasks.length - 1]
          : currentParent;
        target.notes = target.notes ? `${target.notes}\n${noteText}` : noteText;
      }
      continue;
    }

    const indent = getIndentWidth(rawLine);

    // Línea de metadato indentado perteneciente a la tarea padre actual ("- Fecha: ...", "- Límite: ...", "- Nota: ...")
    const metaLine = /^(?:[-*•]\s+)?(fecha|planificado|due|l[ií]mite|deadline|recordatorio|alarma|nota|notas|descripci[oó]n|prioridad|estimaci[oó]n|tiempo|repetir|recurrencia)\s*:\s*(.+)$/i.exec(
      stripMarkdownInline(trimmed),
    );
    if (metaLine && currentParent) {
      const key = normalizeKey(metaLine[1]);
      const val = metaLine[2].trim();
      if (key === 'fecha' || key === 'planificado' || key === 'due') {
        const parts = val.split(/\s+/);
        const res = resolveDateToken(parts[0], todayStr);
        if (res.valid) currentParent.dueDate = res.date;
        if (parts[1]) currentParent.dueTime = normalizeTimeStr(parts[1]);
      } else if (key === 'limite' || key === 'deadline') {
        const parts = val.split(/\s+/);
        const res = resolveDateToken(parts[0], todayStr);
        if (res.valid) currentParent.deadlineDate = res.date;
        if (parts[1]) currentParent.deadlineTime = normalizeTimeStr(parts[1]);
      } else if (key === 'recordatorio' || key === 'alarma') {
        currentParent.reminderSpec = val;
      } else if (key === 'nota' || key === 'notas' || key === 'descripcion') {
        currentParent.notes = currentParent.notes ? `${currentParent.notes}\n${val}` : val;
      } else if (key === 'prioridad') {
        const p = parsePriority(val);
        if (p) currentParent.priority = p;
      } else if (key === 'estimacion' || key === 'tiempo') {
        const ms = parseDurationToMs(val);
        if (ms !== null) {
          currentParent.timeEstimateMs = ms;
          currentParent.estimateRaw = val;
        }
      } else if (key === 'repetir' || key === 'recurrencia') {
        currentParent.repeat = parseRecurrenceExpression(val);
      }
      continue;
    }

    // Procesar como tarea o subtarea
    const cleanedMd = stripMarkdownInline(trimmed);
    const { clean, priority: natPrio, extraDuration } = extractNaturalMeta(cleanedMd);
    const parsed = parseStructuredLine(clean, {
      stripBullets: true,
      parseTags: true,
      parseNotes: true,
      todayStr,
    });

    if (!parsed.title) continue;

    const finalEstMs = parsed.timeEstimateMs || (extraDuration ? parseDurationToMs(extraDuration) || 0 : 0);
    const finalPrio = parsed.priority || natPrio || null;

    if (parentIndent === null || indent <= parentIndent) {
      const mergedTags = [...defaultTags];
      for (const tg of parsed.tags) {
        if (!mergedTags.some((t) => normalizeKey(t) === normalizeKey(tg))) {
          mergedTags.push(tg);
        }
      }
      const task = createEmptyTaskDraft({
        title: parsed.title,
        projectName: parsed.inlineProject || currentProject,
        tags: mergedTags,
        priority: finalPrio,
        dueDate: parsed.dueDate,
        dueTime: parsed.dueTime,
        reminderSpec: parsed.reminderSpec,
        deadlineDate: parsed.deadlineDate,
        deadlineTime: parsed.deadlineTime,
        deadlineReminderSpec: parsed.deadlineReminderSpec,
        timeEstimateMs: finalEstMs,
        estimateRaw: parsed.estimateRaw || extraDuration,
        notes: parsed.notes,
        repeat: parsed.repeat,
        isDone: parsed.isDone,
        sourceLine: lineNum,
        parseErrors: parsed.parseErrors,
      });
      tasks.push(task);
      currentParent = task;
      parentIndent = indent;
    } else if (currentParent) {
      currentParent.subtasks.push(
        createEmptySubtaskDraft({
          title: parsed.title,
          dueDate: parsed.dueDate,
          dueTime: parsed.dueTime,
          reminderSpec: parsed.reminderSpec,
          deadlineDate: parsed.deadlineDate,
          deadlineTime: parsed.deadlineTime,
          deadlineReminderSpec: parsed.deadlineReminderSpec,
          timeEstimateMs: finalEstMs,
          estimateRaw: parsed.estimateRaw || extraDuration,
          notes: parsed.notes,
          isDone: parsed.isDone,
          sourceLine: lineNum,
          parseErrors: parsed.parseErrors,
        }),
      );
    }
  }

  return { tasks, globalErrors };
}

/**
 * Serializa TaskDraft[] de vuelta a texto estructurado limpio para mantener
 * sincronizados el editor de texto y la vista previa (o conservar pendientes tras importar).
 */
export function serializeDraftsToText(drafts = []) {
  if (!Array.isArray(drafts) || drafts.length === 0) return '';

  const fmtDur = (ms) => {
    const n = Number(ms);
    if (!n || n <= 0) return '';
    const mins = Math.round(n / 60000);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m > 0) return `~${h}h${m}m`;
    if (h > 0) return `~${h}h`;
    return `~${m}m`;
  };

  const fmtRepeat = (rep) => {
    if (!rep || rep.invalid) return '';
    const map = {
      DAILY: 'diaria',
      MONDAY_TO_FRIDAY: 'laboral',
      WEEKLY_CURRENT_WEEKDAY: 'semanal',
      MONTHLY_CURRENT_DATE: 'mensual',
      MONTHLY_FIRST_DAY: 'mensual-inicio',
      MONTHLY_LAST_DAY: 'mensual-fin',
      YEARLY_CURRENT_DATE: 'anual',
    };
    let out = '';
    if (map[rep.quickSetting]) {
      out = `repetir:${map[rep.quickSetting]}`;
    } else if (rep.quickSetting === 'CUSTOM') {
      const unitMap = { DAILY: 'dias', WEEKLY: 'semanas', MONTHLY: 'meses', YEARLY: 'anos' };
      const unit = unitMap[rep.repeatCycle] || 'dias';
      const days =
        rep.repeatCycle === 'WEEKLY'
          ? ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
              .filter((k) => rep[k])
              .map((k) => ({ monday: 'lun', tuesday: 'mar', wednesday: 'mie', thursday: 'jue', friday: 'vie', saturday: 'sab', sunday: 'dom' }[k]))
              .join(',')
          : '';
      out = `repetir:"cada ${rep.repeatEvery || 1} ${unit}${days ? ' ' + days : ''}"`;
    }
    if (out && rep.repeatUntilDay) out += ` hasta:${rep.repeatUntilDay}`;
    return out;
  };

  const lines = [];
  let lastProject = '';

  for (const t of drafts) {
    const proj = (t.projectName || '').trim();
    if (proj && proj !== lastProject) {
      if (lines.length > 0) lines.push('');
      lines.push(`[${proj}]`);
      lastProject = proj;
    }

    const parts = [];
    if (t.isDone) parts.push('[x]');
    parts.push((t.title || '').trim());
    if (t.priority === 3) parts.push('p1');
    else if (t.priority === 2) parts.push('p2');
    else if (t.priority === 1) parts.push('p3');
    for (const tg of t.tags || []) parts.push(`#${tg}`);
    if (t.dueDate) parts.push(`@${t.dueDate}${t.dueTime ? ' ' + t.dueTime : ''}`);
    if (t.deadlineDate) parts.push(`!${t.deadlineDate}${t.deadlineTime ? ' ' + t.deadlineTime : ''}`);
    if (t.reminderSpec && t.reminderSpec !== 'none') parts.push(`recordar:${t.reminderSpec}`);
    if (t.deadlineReminderSpec && t.deadlineReminderSpec !== 'none') parts.push(`alarma-limite:${t.deadlineReminderSpec}`);
    const est = fmtDur(t.timeEstimateMs);
    if (est) parts.push(est);
    const repStr = fmtRepeat(t.repeat);
    if (repStr) parts.push(repStr);
    if (t.notes) parts.push(`((${t.notes.replace(/\s*\n\s*/g, ' ')}))`);

    lines.push(parts.filter(Boolean).join(' '));

    for (const s of t.subtasks || []) {
      const sParts = [];
      if (s.isDone) sParts.push('[x]');
      sParts.push((s.title || '').trim());
      if (s.dueDate) sParts.push(`@${s.dueDate}${s.dueTime ? ' ' + s.dueTime : ''}`);
      if (s.deadlineDate) sParts.push(`!${s.deadlineDate}${s.deadlineTime ? ' ' + s.deadlineTime : ''}`);
      const sEst = fmtDur(s.timeEstimateMs);
      if (sEst) sParts.push(sEst);
      if (s.notes) sParts.push(`((${s.notes.replace(/\s*\n\s*/g, ' ')}))`);
      lines.push(`  ${sParts.filter(Boolean).join(' ')}`);
    }
  }

  return lines.join('\n');
}


