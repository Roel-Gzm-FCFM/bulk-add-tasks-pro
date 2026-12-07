/**
 * Utilidades puras para Bulk Add Tasks Pro.
 * Sin dependencias externas, 100% offline.
 */

export const PRIORITY_MAP = {
  1: { value: 1, key: 'low', label: 'Baja', short: 'P3' },
  2: { value: 2, key: 'medium', label: 'Media', short: 'P2' },
  3: { value: 3, key: 'high', label: 'Alta', short: 'P1' },
};

export const WEEKDAY_KEYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

export const WEEKDAY_LABELS_ES = {
  monday: 'Lun',
  tuesday: 'Mar',
  wednesday: 'Mié',
  thursday: 'Jue',
  friday: 'Vie',
  saturday: 'Sáb',
  sunday: 'Dom',
};

const SPANISH_WEEKDAY_MAP = {
  domingo: 0,
  dom: 0,
  lunes: 1,
  lun: 1,
  martes: 2,
  mar: 2,
  miercoles: 3,
  miércoles: 3,
  mie: 3,
  mié: 3,
  jueves: 4,
  jue: 4,
  viernes: 5,
  vie: 5,
  sabado: 6,
  sábado: 6,
  sab: 6,
  sáb: 6,
};

let uidCounter = 0;

export function createDraftId(prefix = 'draft') {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter.toString(36)}`;
}

export function normalizeKey(str) {
  return String(str ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getLocalTodayStr(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidIsoDate(dateStr) {
  if (typeof dateStr !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(year, month - 1, day);
  return (
    dt.getFullYear() === year &&
    dt.getMonth() === month - 1 &&
    dt.getDate() === day
  );
}

export function isValidTimeStr(timeStr) {
  if (typeof timeStr !== 'string') return false;
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) return false;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

export function normalizeTimeStr(timeStr) {
  if (!timeStr) return '';
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(timeStr).trim());
  if (!match) return String(timeStr).trim();
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return String(timeStr).trim();
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function addDaysToIsoDate(isoDate, days) {
  if (!isValidIsoDate(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return getLocalTodayStr(dt);
}

/**
 * Resuelve fechas ISO, DD/MM/YYYY o relativas en español (hoy, mañana, pasado, lunes..domingo).
 * Devuelve { date: 'YYYY-MM-DD', valid: boolean, error?: string }
 */
export function resolveDateToken(rawToken, todayStr = getLocalTodayStr()) {
  const token = String(rawToken ?? '').trim();
  if (!token) return { date: '', valid: true };

  const norm = normalizeKey(token);
  if (norm === 'hoy' || norm === 'today') {
    return { date: todayStr, valid: true };
  }
  if (norm === 'manana' || norm === 'tomorrow') {
    return { date: addDaysToIsoDate(todayStr, 1), valid: true };
  }
  if (norm === 'pasado' || norm === 'pasadomanana') {
    return { date: addDaysToIsoDate(todayStr, 2), valid: true };
  }
  if (Object.prototype.hasOwnProperty.call(SPANISH_WEEKDAY_MAP, norm)) {
    const targetDay = SPANISH_WEEKDAY_MAP[norm];
    const [y, m, d] = todayStr.split('-').map(Number);
    const base = new Date(y, m - 1, d);
    const diff = (targetDay - base.getDay() + 7) % 7 || 7;
    return { date: addDaysToIsoDate(todayStr, diff), valid: true };
  }

  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(token)) {
    const [y, m, d] = token.split('-');
    const padded = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    if (isValidIsoDate(padded)) {
      return { date: padded, valid: true };
    }
    return { date: token, valid: false, error: `Fecha inválida: "${token}"` };
  }

  // DD/MM/YYYY o DD-MM-YYYY
  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(token);
  if (dmy) {
    const padded = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    if (isValidIsoDate(padded)) {
      return { date: padded, valid: true };
    }
    return { date: token, valid: false, error: `Fecha inválida: "${token}"` };
  }

  return { date: token, valid: false, error: `Formato de fecha no reconocido: "${token}"` };
}

export function combineDateTimeToMs(isoDate, timeStr) {
  if (!isValidIsoDate(isoDate) || !isValidTimeStr(timeStr)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const [hh, mm] = normalizeTimeStr(timeStr).split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

/**
 * Parsea duraciones como "30m", "1h", "1h 30m", "1.5h", "1,5h", "90m", "45".
 * Devuelve milisegundos o null si es inválido.
 */
export function parseDurationToMs(input) {
  if (input === null || input === undefined) return 0;
  if (typeof input === 'number' && Number.isFinite(input) && input >= 0) {
    // Si es un número grande (> 1000) asumimos milisegundos si viene de JSON,
    // pero en campos de minutos explícitos se usa parseDurationToMs con string.
    return Math.round(input);
  }
  const raw = String(input).trim().toLowerCase().replace(/,/g, '.');
  if (!raw) return 0;

  // Solo número = minutos
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    return Math.round(parseFloat(raw) * 60 * 1000);
  }

  const pattern = /(\d+(?:\.\d+)?)\s*(d|h|hr|hrs|hora|horas|m|min|mins|minuto|minutos)(?=\d|\s|$)/g;
  let totalMs = 0;
  let matched = false;
  let remainder = raw;
  let match;
  while ((match = pattern.exec(raw)) !== null) {
    matched = true;
    const val = parseFloat(match[1]);
    const unit = match[2];
    if (unit === 'd') totalMs += val * 24 * 60 * 60 * 1000;
    else if (unit.startsWith('h')) totalMs += val * 60 * 60 * 1000;
    else totalMs += val * 60 * 1000;
    remainder = remainder.replace(match[0], '');
  }

  if (!matched || remainder.trim().length > 0) {
    return null;
  }
  return Math.round(totalMs);
}

export function formatDurationMs(ms) {
  const num = Number(ms);
  if (!num || num <= 0) return '';
  const totalMin = Math.round(num / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

/**
 * Normaliza prioridad a 1 (Baja), 2 (Media), 3 (Alta) o null.
 */
export function parsePriority(input) {
  if (input === null || input === undefined || input === '') return null;
  if (typeof input === 'number') {
    if (input === 1 || input === 2 || input === 3) return input;
    return null;
  }
  const norm = normalizeKey(input);
  if (!norm || norm === 'ninguna' || norm === 'none' || norm === 'p4' || norm === '0') {
    return null;
  }
  if (norm === 'p1' || norm === 'alta' || norm === 'high' || norm === 'urgente' || norm === '3') {
    return 3;
  }
  if (norm === 'p2' || norm === 'media' || norm === 'medium' || norm === 'normal' || norm === '2') {
    return 2;
  }
  if (norm === 'p3' || norm === 'baja' || norm === 'low' || norm === '1') {
    return 1;
  }
  return undefined; // valor inválido
}

/**
 * Calcula timestamp de recordatorio dado un spec:
 * - 'none' | '' -> null
 * - 'at_time' | '0m' -> baseMs
 * - '5m' | '15m' | '30m' | '1h' | '2h' | '1d' -> baseMs - offset
 * - 'YYYY-MM-DD HH:MM' -> timestamp absoluto
 */
export function computeReminderTimestamp(spec, baseDate, baseTime) {
  const raw = String(spec ?? '').trim();
  if (!raw || raw === 'none') return { timestamp: null, valid: true };

  // Fecha y hora absoluta
  const absMatch = /^(\d{4}-\d{2}-\d{2})[T\s](\d{1,2}:\d{2})$/.exec(raw);
  if (absMatch) {
    if (!isValidIsoDate(absMatch[1]) || !isValidTimeStr(absMatch[2])) {
      return { timestamp: null, valid: false, error: `Fecha/hora de recordatorio inválida: "${raw}"` };
    }
    return { timestamp: combineDateTimeToMs(absMatch[1], absMatch[2]), valid: true };
  }

  // Offset relativo requiere fecha y hora base
  const baseMs = combineDateTimeToMs(baseDate, baseTime);
  if (baseMs === null) {
    return {
      timestamp: null,
      valid: false,
      error: 'El recordatorio relativo requiere fecha y hora planificada válida.',
    };
  }

  const norm = raw.toLowerCase();
  if (norm === 'at_time' || norm === '0m' || norm === '0' || norm === 'exacta') {
    return { timestamp: baseMs, valid: true };
  }

  const offsetMs = parseDurationToMs(norm);
  if (offsetMs === null) {
    return { timestamp: null, valid: false, error: `Valor de recordatorio no válido: "${raw}"` };
  }
  return { timestamp: baseMs - offsetMs, valid: true };
}

/**
 * Parsea una expresión de recurrencia en español o inglés hacia PluginTaskRepeatCfgSchedule.
 * Ejemplos:
 * - "diaria" / "daily"
 * - "laboral" / "l-v" / "weekdays"
 * - "semanal" / "weekly"
 * - "mensual" / "monthly"
 * - "mensual-inicio" / "mensual-fin"
 * - "anual" / "yearly"
 * - "cada 3 dias" / "cada 2 semanas lun,mie,vie" / "cada 2 meses"
 */
export function parseRecurrenceExpression(raw, untilDay = null) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const norm = normalizeKey(text);

  const attachUntil = (cfg) => {
    if (untilDay) cfg.repeatUntilDay = untilDay;
    return cfg;
  };

  if (norm === 'diaria' || norm === 'diario' || norm === 'daily' || norm === 'todos los dias') {
    return attachUntil({ quickSetting: 'DAILY' });
  }
  if (norm === 'laboral' || norm === 'laborales' || norm === 'l-v' || norm === 'weekdays' || norm === 'monday_to_friday') {
    return attachUntil({ quickSetting: 'MONDAY_TO_FRIDAY' });
  }
  if (norm === 'semanal' || norm === 'weekly' || norm === 'weekly_current_weekday') {
    return attachUntil({ quickSetting: 'WEEKLY_CURRENT_WEEKDAY' });
  }
  if (norm === 'mensual' || norm === 'monthly' || norm === 'monthly_current_date') {
    return attachUntil({ quickSetting: 'MONTHLY_CURRENT_DATE' });
  }
  if (norm === 'mensual-inicio' || norm === 'primer-dia' || norm === 'monthly_first_day') {
    return attachUntil({ quickSetting: 'MONTHLY_FIRST_DAY' });
  }
  if (norm === 'mensual-fin' || norm === 'ultimo-dia' || norm === 'monthly_last_day') {
    return attachUntil({ quickSetting: 'MONTHLY_LAST_DAY' });
  }
  if (norm === 'anual' || norm === 'yearly' || norm === 'yearly_current_date') {
    return attachUntil({ quickSetting: 'YEARLY_CURRENT_DATE' });
  }

  // Personalizada: "cada N dias|semanas|meses|anos [lun,mie,vie]"
  const customMatch = /^(?:cada|every)\s+(\d+)\s+(dia|dias|day|days|semana|semanas|week|weeks|mes|meses|month|months|ano|anos|year|years)(?:\s+([a-z,\s]+))?$/.exec(norm);
  if (customMatch) {
    const repeatEvery = Number(customMatch[1]);
    const unit = customMatch[2];
    const extraDays = customMatch[3] ? customMatch[3].trim() : '';
    let repeatCycle = 'DAILY';
    if (unit.startsWith('sem') || unit.startsWith('week')) repeatCycle = 'WEEKLY';
    else if (unit.startsWith('mes') || unit.startsWith('month')) repeatCycle = 'MONTHLY';
    else if (unit.startsWith('ano') || unit.startsWith('year')) repeatCycle = 'YEARLY';

    const cfg = {
      quickSetting: 'CUSTOM',
      repeatCycle,
      repeatEvery,
    };

    if (repeatCycle === 'WEEKLY') {
      const tokens = extraDays ? extraDays.split(/[\s,]+/).filter(Boolean) : [];
      if (tokens.length > 0) {
        for (const tk of tokens) {
          const idx = SPANISH_WEEKDAY_MAP[tk];
          if (idx !== undefined) {
            cfg[WEEKDAY_KEYS[idx]] = true;
          }
        }
      } else {
        // Por defecto lunes si no se especificaron días
        cfg.monday = true;
      }
    }
    return attachUntil(cfg);
  }

  return { invalid: true, raw: text };
}

export function formatRecurrenceSummary(repeat) {
  if (!repeat) return '';
  if (repeat.invalid) return `Recurrencia inválida (${repeat.raw})`;
  const q = repeat.quickSetting;
  let base = '';
  switch (q) {
    case 'DAILY':
      base = 'Diaria';
      break;
    case 'MONDAY_TO_FRIDAY':
      base = 'Lun–Vie';
      break;
    case 'WEEKLY_CURRENT_WEEKDAY':
      base = 'Semanal';
      break;
    case 'MONTHLY_CURRENT_DATE':
      base = 'Mensual';
      break;
    case 'MONTHLY_FIRST_DAY':
      base = 'Mensual (día 1)';
      break;
    case 'MONTHLY_LAST_DAY':
      base = 'Mensual (último día)';
      break;
    case 'MONTHLY_NTH_WEEKDAY':
      base = 'Mensual (mismo día sem.)';
      break;
    case 'YEARLY_CURRENT_DATE':
      base = 'Anual';
      break;
    case 'CUSTOM': {
      const n = repeat.repeatEvery || 1;
      const units = {
        DAILY: n === 1 ? 'día' : 'días',
        WEEKLY: n === 1 ? 'semana' : 'semanas',
        MONTHLY: n === 1 ? 'mes' : 'meses',
        YEARLY: n === 1 ? 'año' : 'años',
      };
      base = `Cada ${n} ${units[repeat.repeatCycle] || 'días'}`;
      if (repeat.repeatCycle === 'WEEKLY') {
        const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
          .filter((k) => repeat[k])
          .map((k) => WEEKDAY_LABELS_ES[k]);
        if (days.length) base += ` (${days.join(', ')})`;
      }
      break;
    }
    default:
      base = 'Recurrente';
  }
  if (repeat.repeatUntilDay) {
    base += ` · hasta ${repeat.repeatUntilDay}`;
  }
  return base;
}

/**
 * Parser RFC-4180 para CSV (soporta comillas escapadas, saltos de línea dentro de comillas y separador `,` o `;`).
 */
export function parseCsvMatrix(csvText) {
  const clean = String(csvText ?? '').replace(/^\uFEFF/, '');
  if (!clean.trim()) return [];

  // Detectar delimitador en la primera línea no vacía
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => String(cell).trim().length > 0));
}
