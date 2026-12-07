/**
 * Controlador principal de UI para Bulk Add Tasks Pro v1.1.0.
 * Incluye: calendario interactivo, edición masiva, drag & drop de tareas y subtareas,
 * plantillas reutilizables, parser de texto IA, autoguardado, deshacer importación,
 * recuperación ante fallos y renderizado optimizado para 100/500/1000+ tareas.
 */

import {
  PRIORITY_MAP,
  addDaysToIsoDate,
  createDraftId,
  escapeHtml,
  formatDurationMs,
  formatRecurrenceSummary,
  getLocalTodayStr,
  isValidIsoDate,
  normalizeKey,
  parseDurationToMs,
} from '../core/utils.js';
import {
  createEmptySubtaskDraft,
  createEmptyTaskDraft,
  parseAiGeneratedText,
  parseCsvTasks,
  parseJsonTasks,
  parseStructuredText,
  serializeDraftsToText,
} from '../core/parsers.js';
import { getBuiltInTemplates, getFormatExample } from '../core/templates.js';
import { validateBatch } from '../core/validator.js';
import { executeBulkImport, undoBulkImport } from '../core/importer.js';

const STORAGE_KEYS = {
  DRAFT: 'batp_v11_autosave_draft',
  TEMPLATES: 'batp_v11_custom_templates',
  RECOVERY: 'batp_v11_recovery_checkpoint',
  PREFS: 'batp_v11_prefs',
};

const PREVIEW_PAGE_SIZE = 60;

const MONTH_NAMES_ES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const DEMO_DATA = {
  projects: [
    { id: 'proj_trabajo', title: 'Trabajo' },
    { id: 'proj_personal', title: 'Personal' },
    { id: 'proj_producto', title: 'Producto' },
  ],
  tags: [
    { id: 'tag_urgente', title: 'urgente' },
    { id: 'tag_reunion', title: 'reunion' },
    { id: 'tag_equipo', title: 'equipo' },
    { id: 'tag_finanzas', title: 'finanzas' },
  ],
  tasks: [
    { id: 'existing_1', title: 'Revisar correo semanal', projectId: 'proj_trabajo', parentId: null, isDone: false },
  ],
};

function createStandaloneMockApi() {
  const projects = DEMO_DATA.projects.map((p) => ({ ...p }));
  const tags = DEMO_DATA.tags.map((t) => ({ ...t }));
  const tasks = DEMO_DATA.tasks.map((t) => ({ ...t }));
  let seq = 100;

  return {
    __isStandaloneMock: true,
    cfg: { theme: 'light', appVersion: '20.3.2', platform: 'web', isDev: true },
    async getAllProjects() {
      return projects.slice();
    },
    async addProject(data) {
      seq += 1;
      const id = `proj_${seq}`;
      projects.push({ id, title: data.title });
      return id;
    },
    async getAllTags() {
      return tags.slice();
    },
    async addTag(data) {
      seq += 1;
      const id = `tag_${seq}`;
      tags.push({ id, title: data.title });
      return id;
    },
    async getTasks() {
      return tasks.slice();
    },
    async getArchivedTasks() {
      return [];
    },
    async getDayContext() {
      return { todayStr: getLocalTodayStr(), startOfNextDayDiffMs: 0 };
    },
    async getActiveWorkContext() {
      return { id: 'TODAY', type: 'TODAY', title: 'Hoy', taskIds: [] };
    },
    async addTask(data) {
      seq += 1;
      const id = `task_${seq}`;
      tasks.push({ id, ...data });
      return id;
    },
    async updateTask(taskId, updates) {
      const target = tasks.find((t) => t.id === taskId);
      if (target) Object.assign(target, updates);
    },
    async deleteTask(taskId) {
      const idx = tasks.findIndex((t) => t.id === taskId);
      if (idx >= 0) tasks.splice(idx, 1);
      for (let i = tasks.length - 1; i >= 0; i -= 1) {
        if (tasks[i].parentId === taskId) tasks.splice(i, 1);
      }
    },
    async addTaskRepeatCfg(taskId) {
      seq += 1;
      const id = `rep_${seq}`;
      const target = tasks.find((t) => t.id === taskId);
      if (target) target.repeatCfgId = id;
      return id;
    },
    showSnack() {},
  };
}

function safeStorageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key, val) {
  try {
    window.localStorage.setItem(key, val);
  } catch {
    // Ignorar cuotas o contextos restringidos
  }
}

function safeStorageRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignorar
  }
}

export function initApp() {
  const hasRealApi =
    typeof window !== 'undefined' &&
    typeof window.PluginAPI === 'object' &&
    window.PluginAPI !== null;
  const api = hasRealApi ? window.PluginAPI : createStandaloneMockApi();

  const state = {
    isStandalone: !hasRealApi,
    mode: 'text', // 'text' | 'ai' | 'csv' | 'json'
    filter: 'all',
    mobilePane: 'input',
    todayStr: getLocalTodayStr(),
    projects: [],
    tags: [],
    existingTasks: [],
    drafts: [],
    globalErrors: [],
    validation: null,
    isImporting: false,
    editingTaskId: null,
    lastReport: null,
    failedBatchSignature: null,
    visibleLimit: PREVIEW_PAGE_SIZE,
    customTemplates: [],
    recoveryCheckpoint: null,
    dragTaskId: null,
    autoSaveEnabled: true,
    expandedSubtasks: new Set(),
    openMenuTaskId: null,
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    connectionDot: $('connectionDot'),
    connectionLabel: $('connectionLabel'),
    autosavePill: $('autosavePill'),
    standaloneThemeSelect: $('standaloneThemeSelect'),
    btnTemplates: $('btnTemplates'),
    btnNewVisualTask: $('btnNewVisualTask'),
    btnSyntaxHelp: $('btnSyntaxHelp'),
    recoveryBannerContainer: $('recoveryBannerContainer'),
    mobileTabInput: $('mobileTabInput'),
    mobileTabPreview: $('mobileTabPreview'),
    mobilePreviewCount: $('mobilePreviewCount'),
    workspaceGrid: $('workspaceGrid'),
    rawInput: $('rawInput'),
    dropzone: $('dropzone'),
    syntaxBar: $('syntaxBar'),
    aiHintBox: $('aiHintBox'),
    inputStats: $('inputStats'),
    btnLoadExample: $('btnLoadExample'),
    btnUploadFile: $('btnUploadFile'),
    fileInput: $('fileInput'),
    btnExportDraft: $('btnExportDraft'),
    btnClearInput: $('btnClearInput'),
    btnParseNow: $('btnParseNow'),
    defaultProjectSelect: $('defaultProjectSelect'),
    duplicatePolicySelect: $('duplicatePolicySelect'),
    defaultTagsInput: $('defaultTagsInput'),
    optAutoCreateProjects: $('optAutoCreateProjects'),
    optAutoCreateTags: $('optAutoCreateTags'),
    optStripBullets: $('optStripBullets'),
    optCheckArchived: $('optCheckArchived'),
    optAutoSaveDraft: $('optAutoSaveDraft'),
    cardActionMenu: $('cardActionMenu'),
    btnSelectAll: $('btnSelectAll'),
    btnBulkEditOpen: $('btnBulkEditOpen'),
    btnRefreshSP: $('btnRefreshSP'),
    metricTasks: $('metricTasks'),
    metricSubtasks: $('metricSubtasks'),
    metricEstimate: $('metricEstimate'),
    metricIssues: $('metricIssues'),
    newEntitiesHint: $('newEntitiesHint'),
    bulkBar: $('bulkBar'),
    bulkBarTitle: $('bulkBarTitle'),
    btnBulkQuickDate: $('btnBulkQuickDate'),
    btnBulkQuickPrio: $('btnBulkQuickPrio'),
    btnBulkDuplicate: $('btnBulkDuplicate'),
    btnBulkDelete: $('btnBulkDelete'),
    globalAlertsContainer: $('globalAlertsContainer'),
    importReportContainer: $('importReportContainer'),
    previewList: $('previewList'),
    loadMoreWrap: $('loadMoreWrap'),
    btnLoadMore: $('btnLoadMore'),
    progressWrap: $('progressWrap'),
    progressLabel: $('progressLabel'),
    progressPct: $('progressPct'),
    progressFill: $('progressFill'),
    importSummaryText: $('importSummaryText'),
    btnRunImport: $('btnRunImport'),

    // Editor Visual
    taskModalBackdrop: $('taskModalBackdrop'),
    taskModalTitle: $('taskModalTitle'),
    btnCloseTaskModal: $('btnCloseTaskModal'),
    btnCancelTaskModal: $('btnCancelTaskModal'),
    btnSaveTaskModal: $('btnSaveTaskModal'),
    edTitle: $('edTitle'),
    edProject: $('edProject'),
    projectsDatalist: $('projectsDatalist'),
    edTags: $('edTags'),
    edPriorityGroup: $('edPriorityGroup'),
    edEstimate: $('edEstimate'),
    edDueDate: $('edDueDate'),
    btnPickDueCal: $('btnPickDueCal'),
    edDueTime: $('edDueTime'),
    edReminder: $('edReminder'),
    edDeadlineDate: $('edDeadlineDate'),
    btnPickDeadlineCal: $('btnPickDeadlineCal'),
    edDeadlineTime: $('edDeadlineTime'),
    edDeadlineReminder: $('edDeadlineReminder'),
    edRepeatType: $('edRepeatType'),
    edRepeatUntil: $('edRepeatUntil'),
    edRepeatCustomBox: $('edRepeatCustomBox'),
    edRepeatEvery: $('edRepeatEvery'),
    edRepeatCycle: $('edRepeatCycle'),
    edRepeatWeekdaysWrap: $('edRepeatWeekdaysWrap'),
    edWeekdaysGroup: $('edWeekdaysGroup'),
    edRepeatSkipOverdue: $('edRepeatSkipOverdue'),
    edRepeatFromCompletion: $('edRepeatFromCompletion'),
    edNotes: $('edNotes'),
    btnAddSubtaskRow: $('btnAddSubtaskRow'),
    edSubtasksList: $('edSubtasksList'),
    edIsDone: $('edIsDone'),

    // Modal Configuración Masiva
    bulkModalBackdrop: $('bulkModalBackdrop'),
    bulkModalCount: $('bulkModalCount'),
    btnCloseBulkModal: $('btnCloseBulkModal'),
    btnCancelBulkModal: $('btnCancelBulkModal'),
    btnApplyBulkModal: $('btnApplyBulkModal'),
    bulkProject: $('bulkProject'),
    bulkAddTag: $('bulkAddTag'),
    bulkPriority: $('bulkPriority'),
    bulkReminder: $('bulkReminder'),
    bulkDueDate: $('bulkDueDate'),
    btnBulkPickDueCal: $('btnBulkPickDueCal'),
    bulkDueTime: $('bulkDueTime'),
    bulkDeadlineDate: $('bulkDeadlineDate'),
    btnBulkPickDeadlineCal: $('btnBulkPickDeadlineCal'),
    bulkDeadlineTime: $('bulkDeadlineTime'),

    // Modal Calendario Interactivo
    calendarModalBackdrop: $('calendarModalBackdrop'),
    calModalTitle: $('calModalTitle'),
    btnCloseCalModal: $('btnCloseCalModal'),
    btnCancelCalModal: $('btnCancelCalModal'),
    btnConfirmCalModal: $('btnConfirmCalModal'),
    btnCalPrev: $('btnCalPrev'),
    btnCalNext: $('btnCalNext'),
    calMonthLabel: $('calMonthLabel'),
    calDaysGrid: $('calDaysGrid'),
    calTimeChips: $('calTimeChips'),
    calCustomTime: $('calCustomTime'),

    // Modal Plantillas
    templatesModalBackdrop: $('templatesModalBackdrop'),
    btnCloseTemplatesModal: $('btnCloseTemplatesModal'),
    btnOkTemplatesModal: $('btnOkTemplatesModal'),
    builtInTemplatesGrid: $('builtInTemplatesGrid'),
    newTemplateNameInput: $('newTemplateNameInput'),
    btnSaveCurrentTemplate: $('btnSaveCurrentTemplate'),
    customTemplatesGrid: $('customTemplatesGrid'),

    // Modal Guía
    helpModalBackdrop: $('helpModalBackdrop'),
    btnCloseHelpModal: $('btnCloseHelpModal'),
    btnOkHelpModal: $('btnOkHelpModal'),
  };

  /* ========================================================================
     Temas: Claro / Oscuro / Liquid Glass
     ======================================================================== */
  function detectHostTheme() {
    if (state.isStandalone) {
      document.documentElement.setAttribute('data-standalone', '1');
      const params = new URLSearchParams(window.location.search);
      const qTheme = params.get('theme');
      if (qTheme && ['light', 'dark', 'glass-light', 'glass-dark'].includes(qTheme)) {
        el.standaloneThemeSelect.value = qTheme;
      }
      applyStandaloneTheme(el.standaloneThemeSelect.value);
      return;
    }

    const rootStyle = getComputedStyle(document.documentElement);
    const isDarkVar = rootStyle.getPropertyValue('--is-dark-theme').trim();
    const isDark = isDarkVar === '1' || api.cfg?.theme === 'dark';
    const hostBg = rootStyle.getPropertyValue('--bg').trim().toLowerCase();
    const hostCardBg = rootStyle.getPropertyValue('--card-bg').trim().toLowerCase();
    const isTranslucentCard = /rgba\([^,]+,[^,]+,[^,]+,\s*0\.\d+\)/.test(hostCardBg);
    const isGlass = hostBg === 'transparent' || isTranslucentCard;

    document.documentElement.setAttribute('data-sp-theme', isDark ? 'dark' : 'light');
    document.documentElement.setAttribute('data-sp-glass', isGlass ? '1' : '0');
  }

  function applyStandaloneTheme(val) {
    if (val === 'dark') {
      document.documentElement.setAttribute('data-sp-theme', 'dark');
      document.documentElement.setAttribute('data-sp-glass', '0');
    } else if (val === 'glass-light') {
      document.documentElement.setAttribute('data-sp-theme', 'light');
      document.documentElement.setAttribute('data-sp-glass', '1');
    } else if (val === 'glass-dark') {
      document.documentElement.setAttribute('data-sp-theme', 'dark');
      document.documentElement.setAttribute('data-sp-glass', '1');
    } else {
      document.documentElement.setAttribute('data-sp-theme', 'light');
      document.documentElement.setAttribute('data-sp-glass', '0');
    }
  }

  if (!state.isStandalone && typeof MutationObserver !== 'undefined') {
    const themeStyleEl = document.getElementById('injected-theme-vars');
    if (themeStyleEl) {
      const obs = new MutationObserver(() => detectHostTheme());
      obs.observe(themeStyleEl, { childList: true, characterData: true, subtree: true });
    }
  }

  /* ========================================================================
     Autoguardado de borradores (local + SP), preferencias y recuperación
     ======================================================================== */
  let autosaveTimer = null;

  function loadPreferences() {
    try {
      const raw = safeStorageGet(STORAGE_KEYS.PREFS);
      if (raw) {
        const prefs = JSON.parse(raw);
        if (typeof prefs?.autoSaveEnabled === 'boolean') {
          state.autoSaveEnabled = prefs.autoSaveEnabled;
          el.optAutoSaveDraft.checked = prefs.autoSaveEnabled;
        }
      }
    } catch {
      // Ignorar
    }
  }

  function savePreferences() {
    safeStorageSet(
      STORAGE_KEYS.PREFS,
      JSON.stringify({ autoSaveEnabled: state.autoSaveEnabled }),
    );
  }

  async function clearPersistedDraft() {
    clearTimeout(autosaveTimer);
    safeStorageRemove(STORAGE_KEYS.DRAFT);
    el.autosavePill.classList.remove('visible');
    if (typeof api.persistDataSynced === 'function' && !state.isStandalone) {
      try {
        await api.persistDataSynced('', 'draft_v11');
      } catch {
        // Ignorar error de persistencia remota
      }
    }
  }

  function updateInputStatsText() {
    const raw = el.rawInput.value;
    const lineCount = raw ? raw.split(/\r?\n/).length : 0;
    el.inputStats.textContent = `${lineCount} ${lineCount === 1 ? 'línea' : 'líneas'} · Arrastra un archivo .txt, .md, .csv o .json`;
  }

  function syncRawInputFromDrafts() {
    // Mantiene sincronizados el campo de texto y la vista previa tras ediciones visuales
    if (state.mode === 'text' || state.mode === 'ai') {
      el.rawInput.value = serializeDraftsToText(state.drafts);
      if (state.mode === 'ai' && state.drafts.length > 0) {
        setInputMode('text', false);
      }
      updateInputStatsText();
    }
    if (state.drafts.length === 0 && !el.rawInput.value.trim()) {
      clearPersistedDraft();
    } else {
      scheduleAutosave();
    }
  }

  function scheduleAutosave() {
    clearTimeout(autosaveTimer);
    if (!state.autoSaveEnabled) return;

    const currentText = el.rawInput.value;
    if (!currentText.trim() && state.drafts.length === 0) {
      clearPersistedDraft();
      return;
    }

    autosaveTimer = setTimeout(() => {
      if (!state.autoSaveEnabled) return;
      const textToSave = el.rawInput.value;
      if (!textToSave.trim()) {
        clearPersistedDraft();
        return;
      }
      const payload = JSON.stringify({
        mode: state.mode,
        rawInput: textToSave,
        defaultProject: el.defaultProjectSelect.value,
        defaultTags: el.defaultTagsInput.value,
        duplicatePolicy: el.duplicatePolicySelect.value,
        autoCreateProjects: el.optAutoCreateProjects.checked,
        autoCreateTags: el.optAutoCreateTags.checked,
        stripBullets: el.optStripBullets.checked,
        checkArchived: el.optCheckArchived.checked,
        savedAt: Date.now(),
      });
      safeStorageSet(STORAGE_KEYS.DRAFT, payload);
      if (typeof api.persistDataSynced === 'function' && !state.isStandalone) {
        api.persistDataSynced(payload, 'draft_v11').catch(() => {});
      }
      el.autosavePill.classList.add('visible');
      setTimeout(() => el.autosavePill.classList.remove('visible'), 1800);
    }, 350);
  }

  async function restorePersistedState() {
    loadPreferences();

    // 1. Recuperar plantillas personalizadas
    try {
      let tplRaw = safeStorageGet(STORAGE_KEYS.TEMPLATES);
      if (!tplRaw && typeof api.loadSyncedData === 'function' && !state.isStandalone) {
        tplRaw = await api.loadSyncedData('templates_v11');
      }
      if (tplRaw) {
        const parsed = JSON.parse(tplRaw);
        if (Array.isArray(parsed)) state.customTemplates = parsed;
      }
    } catch {
      // Ignorar
    }

    // 2. Recuperar checkpoint de importación interrumpida
    try {
      const recRaw = safeStorageGet(STORAGE_KEYS.RECOVERY);
      if (recRaw) {
        const rec = JSON.parse(recRaw);
        if (rec && Array.isArray(rec.drafts) && rec.remainingCount > 0) {
          state.recoveryCheckpoint = rec;
          renderRecoveryBanner();
        }
      }
    } catch {
      // Ignorar
    }

    // 3. Restaurar borrador pendiente (solo si el autoguardado está activo)
    if (!state.autoSaveEnabled) return;
    try {
      let draftRaw = safeStorageGet(STORAGE_KEYS.DRAFT);
      if (!draftRaw && typeof api.loadSyncedData === 'function' && !state.isStandalone) {
        draftRaw = await api.loadSyncedData('draft_v11');
      }
      if (draftRaw && draftRaw.trim() && !el.rawInput.value.trim()) {
        const d = JSON.parse(draftRaw);
        if (d && typeof d.rawInput === 'string' && d.rawInput.trim()) {
          if (['text', 'ai', 'csv', 'json'].includes(d.mode)) {
            setInputMode(d.mode, false);
          }
          el.rawInput.value = d.rawInput;
          if (d.defaultTags) el.defaultTagsInput.value = d.defaultTags;
          if (d.duplicatePolicy) el.duplicatePolicySelect.value = d.duplicatePolicy;
          if (typeof d.autoCreateProjects === 'boolean') el.optAutoCreateProjects.checked = d.autoCreateProjects;
          if (typeof d.autoCreateTags === 'boolean') el.optAutoCreateTags.checked = d.autoCreateTags;
          if (typeof d.stripBullets === 'boolean') el.optStripBullets.checked = d.stripBullets;
          if (typeof d.checkArchived === 'boolean') el.optCheckArchived.checked = d.checkArchived;
          parseFromRawInput(false);
        }
      }
    } catch {
      // Ignorar
    }
  }

  function renderRecoveryBanner() {
    const rec = state.recoveryCheckpoint;
    if (!rec) {
      el.recoveryBannerContainer.innerHTML = '';
      return;
    }
    el.recoveryBannerContainer.innerHTML = `
      <div class="banner banner-warning">
        <div class="banner-title">
          <span>Se detectó una importación interrumpida (${rec.remainingCount} tarea(s) pendientes)</span>
          <div class="banner-actions">
            <button type="button" class="btn btn-sm btn-primary" data-action="resume-recovery">Reanudar importación</button>
            <button type="button" class="btn btn-sm btn-ghost" data-action="discard-recovery">Descartar</button>
          </div>
        </div>
        <div>Ya se habían creado ${rec.importedDraftIds?.length || 0} tarea(s). Al reanudar, se omitirán automáticamente para evitar duplicados.</div>
      </div>
    `;
  }

  /* ========================================================================
     Carga y sincronización con Super Productivity
     ======================================================================== */
  async function loadSpContext() {
    try {
      const promises = [
        typeof api.getAllProjects === 'function' ? api.getAllProjects() : Promise.resolve([]),
        typeof api.getAllTags === 'function' ? api.getAllTags() : Promise.resolve([]),
        typeof api.getTasks === 'function' ? api.getTasks() : Promise.resolve([]),
        typeof api.getDayContext === 'function' ? api.getDayContext() : Promise.resolve(null),
      ];
      if (el.optCheckArchived.checked && typeof api.getArchivedTasks === 'function') {
        promises.push(api.getArchivedTasks());
      } else {
        promises.push(Promise.resolve([]));
      }

      const [projects, tags, tasks, dayCtx, archivedTasks] = await Promise.all(promises);

      state.projects = (projects || []).filter((p) => !p.isArchived);
      state.tags = tags || [];
      state.existingTasks = [...(tasks || []), ...(archivedTasks || [])];
      if (dayCtx?.todayStr) {
        state.todayStr = dayCtx.todayStr;
      }

      if (state.isStandalone) {
        el.connectionDot.classList.add('standalone');
        el.connectionLabel.textContent = 'Modo vista previa local';
      } else {
        el.connectionDot.classList.remove('standalone');
        const ver = api.cfg?.appVersion ? ` ${api.cfg.appVersion}` : '';
        el.connectionLabel.textContent = `Conectado a Super Productivity${ver}`;
      }

      populateProjectSelectors();
      revalidateAndRender();
    } catch (err) {
      el.connectionDot.classList.add('standalone');
      el.connectionLabel.textContent = `Error al leer datos de SP: ${err?.message || err}`;
    }
  }

  // Suscribirse a dataChanged para mantener prevención de duplicados tras sincronizar
  if (!state.isStandalone && typeof api.registerHook === 'function') {
    try {
      let syncRefreshTimer = null;
      api.registerHook('dataChanged', () => {
        if (state.isImporting) return;
        clearTimeout(syncRefreshTimer);
        syncRefreshTimer = setTimeout(() => {
          loadSpContext();
        }, 600);
      });
    } catch {
      // Ignorar si el host no soporta registerHook en iframe
    }
  }

  function populateProjectSelectors() {
    const currentDefault = el.defaultProjectSelect.value;
    el.defaultProjectSelect.innerHTML =
      '<option value="">Sin proyecto (Bandeja de entrada)</option>' +
      state.projects
        .map((p) => `<option value="${escapeHtml(p.title)}">${escapeHtml(p.title)}</option>`)
        .join('');
    if (currentDefault && state.projects.some((p) => p.title === currentDefault)) {
      el.defaultProjectSelect.value = currentDefault;
    }

    el.projectsDatalist.innerHTML = state.projects
      .map((p) => `<option value="${escapeHtml(p.title)}"></option>`)
      .join('');
  }

  /* ========================================================================
     Parsing, Validación y Renderizado Optimizado
     ======================================================================== */
  function getDefaultTagsArray() {
    return el.defaultTagsInput.value
      .split(/[,;]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);
  }

  function setInputMode(newMode, shouldParse = true) {
    state.mode = newMode;
    document.querySelectorAll('.segmented-btn[data-mode]').forEach((b) => {
      const active = b.getAttribute('data-mode') === newMode;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    el.syntaxBar.hidden = newMode !== 'text';
    el.aiHintBox.hidden = newMode !== 'ai';
    if (shouldParse) {
      parseFromRawInput();
    }
  }

  function getBatchSignature() {
    return JSON.stringify(
      state.drafts.map((t) => [
        t.selected,
        t.title,
        t.projectName,
        t.priority,
        t.dueDate,
        t.dueTime,
        t.deadlineDate,
        t.timeEstimateMs,
        (t.subtasks || []).length,
      ]),
    );
  }

  function parseFromRawInput(saveDraft = true) {
    const raw = el.rawInput.value;
    const opts = {
      defaultProjectName: el.defaultProjectSelect.value,
      defaultTags: getDefaultTagsArray(),
      todayStr: state.todayStr,
      stripBullets: el.optStripBullets.checked,
      parseTags: true,
      parseNotes: true,
    };

    let result;
    if (state.mode === 'csv') result = parseCsvTasks(raw, opts);
    else if (state.mode === 'json') result = parseJsonTasks(raw, opts);
    else if (state.mode === 'ai') result = parseAiGeneratedText(raw, opts);
    else result = parseStructuredText(raw, opts);

    state.drafts = result.tasks;
    state.globalErrors = result.globalErrors;
    state.visibleLimit = PREVIEW_PAGE_SIZE;

    const lineCount = raw ? raw.split(/\r?\n/).length : 0;
    el.inputStats.textContent = `${lineCount} ${lineCount === 1 ? 'línea' : 'líneas'} · Arrastra un archivo .txt, .md, .csv o .json`;

    revalidateAndRender();
    if (saveDraft) scheduleAutosave();
  }

  function revalidateAndRender() {
    state.validation = validateBatch(state.drafts, {
      projects: state.projects,
      tags: state.tags,
      existingTasks: state.existingTasks,
      todayStr: state.todayStr,
      autoCreateProjects: el.optAutoCreateProjects.checked,
      autoCreateTags: el.optAutoCreateTags.checked,
      duplicatePolicy: el.duplicatePolicySelect.value,
      globalErrors: state.globalErrors,
    });

    renderMetricsAndAlerts();
    renderBulkBar();
    renderPreviewList();
    renderImportBar();
  }

  function renderMetricsAndAlerts() {
    const { summary, globalErrors } = state.validation;
    el.metricTasks.textContent = String(summary.selectedTasks);
    el.metricSubtasks.textContent = String(summary.selectedSubtasks);
    el.metricEstimate.textContent = formatDurationMs(summary.totalEstimateMs) || '0m';

    const issuesTotal = summary.blockingErrorsCount + summary.duplicatesCount;
    el.metricIssues.textContent = String(issuesTotal);
    el.metricIssues.className = 'metric-value';
    if (summary.blockingErrorsCount > 0) el.metricIssues.classList.add('danger');
    else if (summary.duplicatesCount > 0) el.metricIssues.classList.add('warning');

    el.mobilePreviewCount.textContent = String(summary.totalTasks);

    const newHints = [];
    if (summary.newProjects.length > 0) newHints.push(`+${summary.newProjects.length} proyecto(s)`);
    if (summary.newTags.length > 0) newHints.push(`+${summary.newTags.length} etiqueta(s)`);
    el.newEntitiesHint.textContent = newHints.join(' · ');

    if (globalErrors.length > 0) {
      el.globalAlertsContainer.innerHTML = `
        <div class="banner banner-error">
          <div class="banner-title">Errores de estructura (${globalErrors.length})</div>
          <ul>${globalErrors.map((e) => `<li>${escapeHtml(e.message)}</li>`).join('')}</ul>
        </div>
      `;
    } else {
      el.globalAlertsContainer.innerHTML = '';
    }

    renderImportReport();
  }

  function renderBulkBar() {
    const selectedCount = state.drafts.filter((t) => t.selected).length;
    el.btnBulkEditOpen.disabled = selectedCount === 0;
    if (selectedCount >= 2) {
      el.bulkBar.hidden = false;
      el.bulkBarTitle.textContent = `${selectedCount} tareas seleccionadas`;
    } else {
      el.bulkBar.hidden = true;
    }
  }

  function renderImportReport() {
    const rep = state.lastReport;
    if (!rep) {
      el.importReportContainer.innerHTML = '';
      return;
    }

    if (rep.undone) {
      el.importReportContainer.innerHTML = `
        <div class="banner banner-warning">
          <div class="banner-title">
            <span>Importación deshecha</span>
            <button type="button" class="btn btn-sm btn-ghost" data-action="dismiss-report">Cerrar</button>
          </div>
          <div>Se eliminaron ${rep.undoneDeletedCount} tarea(s) padre (y sus subtareas asociadas) de Super Productivity.</div>
        </div>
      `;
      return;
    }

    if (rep.success) {
      const parts = [
        `${rep.createdTasksCount} tarea(s)`,
        rep.createdSubtasksCount > 0 ? `${rep.createdSubtasksCount} subtarea(s)` : null,
        rep.createdRepeatsCount > 0 ? `${rep.createdRepeatsCount} recurrencia(s)` : null,
        rep.createdProjects.length > 0 ? `${rep.createdProjects.length} proyecto(s)` : null,
        rep.createdTags.length > 0 ? `${rep.createdTags.length} etiqueta(s)` : null,
        rep.skippedDuplicatesCount > 0 ? `${rep.skippedDuplicatesCount} duplicado(s) omitido(s)` : null,
      ].filter(Boolean);

      const canUndo =
        typeof api.deleteTask === 'function' &&
        Array.isArray(rep.createdTaskIds) &&
        rep.createdTaskIds.length > 0;

      const warnHtml = rep.warnings.length
        ? `<ul>${rep.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`
        : '';

      el.importReportContainer.innerHTML = `
        <div class="banner banner-success">
          <div class="banner-title">
            <span>Importación completada</span>
            <div class="banner-actions">
              ${canUndo ? `<button type="button" class="btn btn-sm btn-danger" data-action="undo-import">Deshacer importación (${rep.createdTaskIds.length})</button>` : ''}
              <button type="button" class="btn btn-sm btn-ghost" data-action="dismiss-report">Cerrar</button>
            </div>
          </div>
          <div>Se importaron: ${escapeHtml(parts.join(' · '))}.</div>
          ${warnHtml}
        </div>
      `;
    } else {
      el.importReportContainer.innerHTML = `
        <div class="banner banner-error">
          <div class="banner-title">
            <span>Importación detenida por error</span>
            <button type="button" class="btn btn-sm btn-ghost" data-action="dismiss-report">Cerrar</button>
          </div>
          <div>${escapeHtml(rep.errorMessage || 'Error desconocido')}</div>
          <div>Confirmadas antes del fallo: <strong>${rep.createdTasksCount} tarea(s)</strong> y <strong>${rep.createdSubtasksCount} subtarea(s)</strong>.</div>
        </div>
      `;
    }
  }

  function renderPreviewList() {
    if (state.drafts.length === 0) {
      el.loadMoreWrap.hidden = true;
      el.previewList.innerHTML = `
        <div class="empty-state">
          <h3>Sin tareas en la vista previa</h3>
          <p>Pega una lista en Texto, Texto IA, CSV o JSON, abre <strong>Plantillas</strong> o pulsa <strong>+ Nueva tarea</strong>.</p>
        </div>
      `;
      return;
    }

    const valMap = new Map(state.validation.items.map((v) => [v.id, v]));
    const filtered = state.drafts.filter((task) => {
      const v = valMap.get(task.id);
      const hasErr =
        (v?.errors?.length || 0) > 0 ||
        (v?.subtasks || []).some((s) => s.errors.length > 0);
      const isDup = Boolean(v?.duplicateType);
      if (state.filter === 'errors') return hasErr;
      if (state.filter === 'duplicates') return isDup;
      if (state.filter === 'valid') return !hasErr && !v?.willSkipAsDuplicate;
      return true;
    });

    if (filtered.length === 0) {
      el.loadMoreWrap.hidden = true;
      el.previewList.innerHTML = `
        <div class="empty-state">
          <h3>Ninguna tarea coincide con el filtro</h3>
          <p>Cambia el filtro superior a "Todas" para ver la lista completa.</p>
        </div>
      `;
      return;
    }

    const slice = filtered.slice(0, state.visibleLimit);
    const remaining = filtered.length - slice.length;
    if (remaining > 0) {
      el.loadMoreWrap.hidden = false;
      el.btnLoadMore.textContent = `Mostrar ${Math.min(PREVIEW_PAGE_SIZE, remaining)} más (quedan ${remaining})`;
    } else {
      el.loadMoreWrap.hidden = true;
    }

    el.previewList.innerHTML = slice
      .map((task) => {
        const v = valMap.get(task.id);
        const subValMap = new Map((v?.subtasks || []).map((s) => [s.id, s]));
        const hasErr =
          (v?.errors?.length || 0) > 0 ||
          (v?.subtasks || []).some((s) => s.errors.length > 0);
        const isSkipped = !task.selected || Boolean(v?.willSkipAsDuplicate);

        const badges = [];
        if (task.priority && PRIORITY_MAP[task.priority]) {
          const p = PRIORITY_MAP[task.priority];
          const pClass = task.priority === 3 ? 'badge-p1' : task.priority === 2 ? 'badge-p2' : 'badge-p3';
          badges.push(`<span class="badge ${pClass}">${p.short} · ${p.label}</span>`);
        }
        if (task.projectName) {
          const newCls = v?.projectWillBeCreated ? ' badge-new' : '';
          const newTxt = v?.projectWillBeCreated ? ' (nuevo)' : '';
          badges.push(`<span class="badge badge-project${newCls}">${escapeHtml(task.projectName)}${newTxt}</span>`);
        }
        for (const tg of task.tags || []) {
          const isNew = (v?.missingTags || []).some((m) => normalizeKey(m) === normalizeKey(tg));
          badges.push(
            `<span class="badge${isNew ? ' badge-new' : ''}">#${escapeHtml(tg)}${isNew ? ' (nueva)' : ''}</span>`,
          );
        }
        if (task.dueDate) {
          const dtLabel = task.dueTime ? `${task.dueDate} ${task.dueTime}` : task.dueDate;
          badges.push(`<span class="badge">Plan: ${escapeHtml(dtLabel)}</span>`);
        }
        if (task.reminderSpec && task.reminderSpec !== 'none') {
          const remLabel = task.reminderSpec === 'at_time' ? 'A la hora' : `-${task.reminderSpec}`;
          badges.push(`<span class="badge badge-reminder">Alarma: ${escapeHtml(remLabel)}</span>`);
        }
        if (task.deadlineDate) {
          const dlLabel = task.deadlineTime ? `${task.deadlineDate} ${task.deadlineTime}` : task.deadlineDate;
          badges.push(`<span class="badge badge-deadline">Límite: ${escapeHtml(dlLabel)}</span>`);
        }
        if (task.deadlineReminderSpec && task.deadlineReminderSpec !== 'none') {
          const dlrLabel = task.deadlineReminderSpec === 'at_time' ? 'A la hora' : `-${task.deadlineReminderSpec}`;
          badges.push(`<span class="badge badge-reminder">Alarma límite: ${escapeHtml(dlrLabel)}</span>`);
        }
        if (task.timeEstimateMs > 0) {
          badges.push(`<span class="badge">Est: ${escapeHtml(formatDurationMs(task.timeEstimateMs))}</span>`);
        }
        if (task.repeat) {
          badges.push(`<span class="badge badge-repeat">${escapeHtml(formatRecurrenceSummary(task.repeat))}</span>`);
        }
        if (v?.duplicateType) {
          const dupTxt = v.duplicateType === 'existing' ? 'Duplicada en SP' : 'Duplicada en lote';
          const skipTxt = v.willSkipAsDuplicate ? ' · se omitirá' : '';
          badges.push(`<span class="badge badge-dup">${dupTxt}${skipTxt}</span>`);
        }

        const issuesHtml =
          (v?.errors?.length || 0) + (v?.warnings?.length || 0) > 0
            ? `<div class="task-issues">
                ${(v.errors || []).map((e) => `<div class="issue-error">✕ ${escapeHtml(e)}</div>`).join('')}
                ${(v.warnings || []).map((w) => `<div class="issue-warn">⚠ ${escapeHtml(w)}</div>`).join('')}
              </div>`
            : '';

        const notesHtml = task.notes
          ? `<div class="task-notes-preview">${escapeHtml(task.notes)}</div>`
          : '';

        const subCount = task.subtasks ? task.subtasks.length : 0;
        const subEstMs = (task.subtasks || []).reduce(
          (acc, s) => acc + (s.selected ? Number(s.timeEstimateMs) || 0 : 0),
          0,
        );
        const isDesktopDefault = typeof window !== 'undefined' && window.innerWidth > 640;
        const isExpanded = state.expandedSubtasks.has(task.id) || (isDesktopDefault && !state.expandedSubtasks.has(`__collapsed:${task.id}`));

        const subtasksToggleHtml =
          subCount > 0
            ? `<button type="button" class="subtasks-toggle-btn" data-action="toggle-subtasks" data-task-id="${task.id}" aria-expanded="${isExpanded ? 'true' : 'false'}">
                <span class="subtasks-toggle-chevron" aria-hidden="true">▸</span>
                <span>${subCount} ${subCount === 1 ? 'subtarea' : 'subtareas'}${subEstMs > 0 ? ' · ' + formatDurationMs(subEstMs) : ''}</span>
              </button>`
            : '';

        const subtasksHtml =
          subCount > 0 && isExpanded
            ? `<div class="subtasks-box">
                ${task.subtasks
                  .map((sub, sIdx) => {
                    const sv = subValMap.get(sub.id);
                    const subErr = (sv?.errors?.length || 0) > 0;
                    const subMeta = [
                      sub.dueDate ? `Plan: ${sub.dueDate}${sub.dueTime ? ' ' + sub.dueTime : ''}` : null,
                      sub.deadlineDate ? `Límite: ${sub.deadlineDate}` : null,
                      sub.timeEstimateMs > 0 ? `Est: ${formatDurationMs(sub.timeEstimateMs)}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return `
                      <div class="subtask-row${subErr ? ' has-error' : ''}">
                        <div class="subtask-left">
                          <input type="checkbox" class="task-check" data-action="toggle-sub" data-task-id="${task.id}" data-sub-id="${sub.id}" ${sub.selected ? 'checked' : ''} aria-label="Incluir subtarea" />
                          <div style="min-width:0;flex:1;">
                            <div class="${sub.isDone ? 'task-title-text done' : ''}" style="font-weight:500;">${escapeHtml(sub.title || '(Sin título)')}</div>
                            ${subMeta ? `<div style="font-size:11.5px;color:var(--bp-text-muted);">${escapeHtml(subMeta)}</div>` : ''}
                            ${sub.notes ? `<div style="font-size:11.5px;color:var(--bp-text-muted);">${escapeHtml(sub.notes)}</div>` : ''}
                            ${(sv?.errors || []).map((e) => `<div class="issue-error" style="font-size:11.5px;">✕ ${escapeHtml(e)}</div>`).join('')}
                          </div>
                        </div>
                        <div class="subtask-actions">
                          ${sIdx > 0 ? `<button type="button" class="btn btn-icon btn-ghost" data-action="move-sub-up" data-task-id="${task.id}" data-sub-id="${sub.id}" title="Subir subtarea" aria-label="Subir subtarea">↑</button>` : ''}
                          ${sIdx < task.subtasks.length - 1 ? `<button type="button" class="btn btn-icon btn-ghost" data-action="move-sub-down" data-task-id="${task.id}" data-sub-id="${sub.id}" title="Bajar subtarea" aria-label="Bajar subtarea">↓</button>` : ''}
                          <button type="button" class="btn btn-icon btn-danger-ghost" data-action="delete-sub" data-task-id="${task.id}" data-sub-id="${sub.id}" title="Eliminar subtarea" aria-label="Eliminar subtarea">✕</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>`
            : '';

        return `
          <article class="task-card${hasErr ? ' has-error' : ''}${isSkipped ? ' is-skipped' : ''}" data-task-id="${task.id}" draggable="true">
            <div class="task-card-header">
              <span class="drag-handle" title="Arrastra para reordenar" aria-hidden="true">⋮⋮</span>
              <input type="checkbox" class="task-check" data-action="toggle-task" data-task-id="${task.id}" ${task.selected ? 'checked' : ''} aria-label="Seleccionar tarea" />
              <div class="task-title-text${task.isDone ? ' done' : ''}">${escapeHtml(task.title || '(Sin título)')}</div>
              <div class="task-card-actions">
                <button type="button" class="btn btn-sm desktop-edit-btn" data-action="edit-task" data-task-id="${task.id}">Editar</button>
                <button type="button" class="task-more-btn" data-action="open-card-menu" data-task-id="${task.id}" title="Más acciones" aria-label="Más acciones" aria-haspopup="menu">⋮</button>
              </div>
            </div>
            <div class="task-card-body">
              ${badges.length ? `<div class="meta-row">${badges.join('')}</div>` : ''}
              ${notesHtml}
              ${issuesHtml}
              ${subtasksToggleHtml}
            </div>
            ${subtasksHtml}
          </article>
        `;
      })
      .join('');
  }

  function renderImportBar() {
    const { summary } = state.validation;
    const currentSig = getBatchSignature();
    const isBlockedByUnchangedFailure =
      Boolean(state.failedBatchSignature) && state.failedBatchSignature === currentSig;

    const canClick =
      !state.isImporting && summary.canImport && !isBlockedByUnchangedFailure;
    el.btnRunImport.disabled = !canClick;

    if (state.isImporting) {
      el.btnRunImport.textContent = 'Importando…';
      return;
    }

    if (isBlockedByUnchangedFailure) {
      el.importSummaryText.textContent =
        'Reintento bloqueado: edita la lista tras el fallo anterior para evitar duplicados.';
      el.btnRunImport.textContent = 'Editar para reintentar';
    } else if (summary.blockingErrorsCount > 0) {
      el.importSummaryText.textContent = `Corrige ${summary.blockingErrorsCount} error(es) o desmarca las tareas con fallo.`;
      el.btnRunImport.textContent = `Importar (${summary.selectedTasks})`;
    } else if (summary.selectedTasks === 0) {
      el.importSummaryText.textContent =
        'Pega tareas, elige una plantilla o pulsa "+ Nueva tarea".';
      el.btnRunImport.textContent = 'Importar tareas';
    } else {
      const subTxt = summary.selectedSubtasks > 0 ? ` y ${summary.selectedSubtasks} subtarea(s)` : '';
      el.importSummaryText.textContent = `Listo para importar ${summary.selectedTasks} tarea(s)${subTxt}.`;
      el.btnRunImport.textContent = `Importar ${summary.selectedTasks} tarea${summary.selectedTasks === 1 ? '' : 's'}`;
    }
  }

  /* ========================================================================
     Calendario Interactivo y Selector Visual de Hora
     ======================================================================== */
  let calState = {
    viewYear: 2026,
    viewMonth: 11, // 0-indexed
    selectedDate: '',
    selectedTime: '',
    onConfirm: null,
  };

  function openCalendarPicker({ title, initialDate, initialTime, onConfirm }) {
    el.calModalTitle.textContent = title || 'Seleccionar fecha y hora';
    const baseStr = isValidIsoDate(initialDate) ? initialDate : state.todayStr;
    const [y, m] = baseStr.split('-').map(Number);
    calState = {
      viewYear: y,
      viewMonth: m - 1,
      selectedDate: isValidIsoDate(initialDate) ? initialDate : '',
      selectedTime: initialTime || '',
      onConfirm,
    };
    el.calCustomTime.value = calState.selectedTime;
    renderCalendarGrid();
    renderCalendarTimeChips();
    el.calendarModalBackdrop.hidden = false;
  }

  function renderCalendarGrid() {
    el.calMonthLabel.textContent = `${MONTH_NAMES_ES[calState.viewMonth]} ${calState.viewYear}`;
    const firstOfMonth = new Date(calState.viewYear, calState.viewMonth, 1);
    // Lunes = 0 .. Domingo = 6
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const startDate = new Date(calState.viewYear, calState.viewMonth, 1 - startOffset);

    const cells = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
      const iso = getLocalTodayStr(d);
      const isOther = d.getMonth() !== calState.viewMonth;
      const isToday = iso === state.todayStr;
      const isSelected = iso === calState.selectedDate;
      const cls = [
        'cal-day',
        isOther ? 'other-month' : '',
        isToday ? 'is-today' : '',
        isSelected ? 'is-selected' : '',
      ]
        .filter(Boolean)
        .join(' ');
      cells.push(`<button type="button" class="${cls}" data-cal-iso="${iso}">${d.getDate()}</button>`);
    }
    el.calDaysGrid.innerHTML = cells.join('');
  }

  function renderCalendarTimeChips() {
    el.calTimeChips.querySelectorAll('.time-chip').forEach((btn) => {
      const t = btn.getAttribute('data-cal-time');
      btn.classList.toggle('active', t === calState.selectedTime);
    });
  }

  /* ========================================================================
     Editor Visual de Tarea (Modal)
     ======================================================================== */
  let modalSubtasks = [];
  let modalPriority = null;

  function openVisualEditor(taskId = null) {
    state.editingTaskId = taskId;
    const task = taskId
      ? state.drafts.find((t) => t.id === taskId)
      : createEmptyTaskDraft({
          projectName: el.defaultProjectSelect.value,
          tags: getDefaultTagsArray(),
        });

    if (!task) return;

    el.taskModalTitle.textContent = taskId ? 'Editar tarea' : 'Nueva tarea visual';
    el.edTitle.value = task.title || '';
    el.edProject.value = task.projectName || '';
    el.edTags.value = (task.tags || []).join(', ');
    modalPriority = task.priority || null;
    updateModalPriorityUI();

    el.edEstimate.value =
      task.timeEstimateMs > 0 ? formatDurationMs(task.timeEstimateMs) : task.estimateRaw || '';
    el.edDueDate.value = task.dueDate || '';
    el.edDueTime.value = task.dueTime || '';
    el.edReminder.value = task.reminderSpec || '';
    el.edDeadlineDate.value = task.deadlineDate || '';
    el.edDeadlineTime.value = task.deadlineTime || '';
    el.edDeadlineReminder.value = task.deadlineReminderSpec || '';

    const rep = task.repeat && !task.repeat.invalid ? task.repeat : null;
    el.edRepeatType.value = rep?.quickSetting || '';
    el.edRepeatUntil.value = rep?.repeatUntilDay || '';
    el.edRepeatEvery.value = String(rep?.repeatEvery || 1);
    el.edRepeatCycle.value = rep?.repeatCycle || 'DAILY';
    el.edRepeatSkipOverdue.checked = Boolean(rep?.skipOverdue);
    el.edRepeatFromCompletion.checked = Boolean(rep?.repeatFromCompletionDate);

    el.edWeekdaysGroup.querySelectorAll('.weekday-btn').forEach((btn) => {
      const day = btn.getAttribute('data-day');
      btn.classList.toggle('active', Boolean(rep?.[day]));
    });
    updateRepeatCustomVisibility();

    el.edNotes.value = task.notes || '';
    el.edIsDone.checked = Boolean(task.isDone);

    modalSubtasks = (task.subtasks || []).map((s) => ({ ...s }));
    renderModalSubtasks();

    el.taskModalBackdrop.hidden = false;
    el.edTitle.focus();
  }

  function closeVisualEditor() {
    el.taskModalBackdrop.hidden = true;
    state.editingTaskId = null;
  }

  function updateModalPriorityUI() {
    el.edPriorityGroup.querySelectorAll('.prio-btn').forEach((btn) => {
      const val = btn.getAttribute('data-prio');
      const isMatch = (val === '' && !modalPriority) || Number(val) === modalPriority;
      btn.classList.toggle('active', isMatch);
    });
  }

  function updateRepeatCustomVisibility() {
    const isCustom = el.edRepeatType.value === 'CUSTOM';
    el.edRepeatCustomBox.hidden = !isCustom;
    el.edRepeatWeekdaysWrap.hidden = !isCustom || el.edRepeatCycle.value !== 'WEEKLY';
  }

  function renderModalSubtasks() {
    if (modalSubtasks.length === 0) {
      el.edSubtasksList.innerHTML =
        '<div style="font-size:12px;color:var(--bp-text-muted);">Sin subtareas todavía. Pulsa "+ Añadir subtarea".</div>';
      return;
    }

    el.edSubtasksList.innerHTML = modalSubtasks
      .map(
        (sub, idx) => `
        <div class="subtask-editor-item" data-sub-idx="${idx}">
          <input type="text" class="input sub-title-input" value="${escapeHtml(sub.title)}" placeholder="Título de la subtarea" />
          <input type="date" class="input sub-date-input" value="${escapeHtml(sub.dueDate || '')}" aria-label="Fecha subtarea" />
          <input type="text" class="input sub-est-input" value="${escapeHtml(sub.timeEstimateMs > 0 ? formatDurationMs(sub.timeEstimateMs) : '')}" placeholder="Ej: 15m" aria-label="Estimación subtarea" />
          <button type="button" class="btn btn-icon btn-danger-ghost" data-remove-sub-idx="${idx}" aria-label="Eliminar subtarea">✕</button>
        </div>
      `,
      )
      .join('');
  }

  function collectModalSubtasks() {
    const rows = el.edSubtasksList.querySelectorAll('.subtask-editor-item');
    const collected = [];
    rows.forEach((row, idx) => {
      const existing = modalSubtasks[idx] || createEmptySubtaskDraft();
      const title = row.querySelector('.sub-title-input')?.value.trim() || '';
      const dueDate = row.querySelector('.sub-date-input')?.value.trim() || '';
      const estStr = row.querySelector('.sub-est-input')?.value.trim() || '';
      const estMs = estStr ? parseDurationToMs(estStr) : 0;
      if (title) {
        collected.push(
          createEmptySubtaskDraft({
            ...existing,
            title,
            dueDate,
            timeEstimateMs: estMs !== null ? estMs : 0,
            estimateRaw: estStr,
            parseErrors: estStr && estMs === null ? [`Tiempo estimado inválido: "${estStr}"`] : [],
          }),
        );
      }
    });
    return collected;
  }

  function saveVisualEditor() {
    const title = el.edTitle.value.trim();
    if (!title) {
      el.edTitle.focus();
      return;
    }

    const estRaw = el.edEstimate.value.trim();
    const estMs = estRaw ? parseDurationToMs(estRaw) : 0;
    const parseErrors = [];
    if (estRaw && estMs === null) parseErrors.push(`Tiempo estimado inválido: "${estRaw}"`);

    const tags = el.edTags.value
      .split(/[,;]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);

    let repeat = null;
    const repType = el.edRepeatType.value;
    if (repType) {
      repeat = { quickSetting: repType };
      if (el.edRepeatUntil.value) repeat.repeatUntilDay = el.edRepeatUntil.value;
      if (repType === 'CUSTOM') {
        repeat.repeatCycle = el.edRepeatCycle.value;
        repeat.repeatEvery = Math.max(1, parseInt(el.edRepeatEvery.value, 10) || 1);
        repeat.skipOverdue = el.edRepeatSkipOverdue.checked;
        repeat.repeatFromCompletionDate = el.edRepeatFromCompletion.checked;
        if (repeat.repeatCycle === 'WEEKLY') {
          el.edWeekdaysGroup.querySelectorAll('.weekday-btn.active').forEach((btn) => {
            repeat[btn.getAttribute('data-day')] = true;
          });
        }
      }
    }

    const updatedFields = {
      title,
      projectName: el.edProject.value.trim(),
      tags,
      priority: modalPriority,
      dueDate: el.edDueDate.value.trim(),
      dueTime: el.edDueTime.value.trim(),
      reminderSpec: el.edReminder.value,
      deadlineDate: el.edDeadlineDate.value.trim(),
      deadlineTime: el.edDeadlineTime.value.trim(),
      deadlineReminderSpec: el.edDeadlineReminder.value,
      timeEstimateMs: estMs !== null ? estMs : 0,
      estimateRaw: estRaw,
      notes: el.edNotes.value.trim(),
      repeat,
      isDone: el.edIsDone.checked,
      subtasks: collectModalSubtasks(),
      parseErrors,
    };

    if (state.editingTaskId) {
      const idx = state.drafts.findIndex((t) => t.id === state.editingTaskId);
      if (idx >= 0) state.drafts[idx] = { ...state.drafts[idx], ...updatedFields };
    } else {
      state.drafts.push(createEmptyTaskDraft(updatedFields));
    }

    closeVisualEditor();
    revalidateAndRender();
    syncRawInputFromDrafts();
    if (window.innerWidth <= 640) setMobilePane('preview');
  }

  /* ========================================================================
     Configuración Masiva (Modal)
     ======================================================================== */
  function openBulkModal() {
    const selected = state.drafts.filter((t) => t.selected);
    if (selected.length === 0) return;
    el.bulkModalCount.textContent = String(selected.length);
    el.bulkProject.value = '';
    el.bulkAddTag.value = '';
    el.bulkPriority.value = '__keep__';
    el.bulkReminder.value = '__keep__';
    el.bulkDueDate.value = '';
    el.bulkDueTime.value = '';
    el.bulkDeadlineDate.value = '';
    el.bulkDeadlineTime.value = '';
    el.bulkModalBackdrop.hidden = false;
  }

  function applyBulkChanges() {
    const proj = el.bulkProject.value.trim();
    const newTag = el.bulkAddTag.value.replace(/^#/, '').trim();
    const prio = el.bulkPriority.value;
    const rem = el.bulkReminder.value;
    const dueDate = el.bulkDueDate.value.trim();
    const dueTime = el.bulkDueTime.value.trim();
    const dlDate = el.bulkDeadlineDate.value.trim();
    const dlTime = el.bulkDeadlineTime.value.trim();

    for (const task of state.drafts) {
      if (!task.selected) continue;
      if (proj) task.projectName = proj;
      if (newTag && !task.tags.some((t) => normalizeKey(t) === normalizeKey(newTag))) {
        task.tags.push(newTag);
      }
      if (prio !== '__keep__') task.priority = prio ? Number(prio) : null;
      if (rem !== '__keep__') task.reminderSpec = rem;
      if (dueDate) task.dueDate = dueDate;
      if (dueTime) task.dueTime = dueTime;
      if (dlDate) task.deadlineDate = dlDate;
      if (dlTime) task.deadlineTime = dlTime;
    }

    el.bulkModalBackdrop.hidden = true;
    revalidateAndRender();
    syncRawInputFromDrafts();
  }

  /* ========================================================================
     Biblioteca de Plantillas Reutilizables
     ======================================================================== */
  function renderTemplatesModal() {
    const builtIns = getBuiltInTemplates(state.todayStr);
    el.builtInTemplatesGrid.innerHTML = builtIns
      .map(
        (tpl) => `
        <div class="template-card">
          <span class="template-cat">${escapeHtml(tpl.category)}</span>
          <div class="template-name">${escapeHtml(tpl.name)}</div>
          <div class="template-desc">${escapeHtml(tpl.description)}</div>
          <button type="button" class="btn btn-sm btn-primary" data-use-builtin="${tpl.id}">Usar plantilla</button>
        </div>
      `,
      )
      .join('');

    if (state.customTemplates.length === 0) {
      el.customTemplatesGrid.innerHTML =
        '<div style="grid-column:1/-1;font-size:12.5px;color:var(--bp-text-muted);">Aún no has guardado plantillas propias. Escribe un nombre arriba para guardar tu entrada actual.</div>';
    } else {
      el.customTemplatesGrid.innerHTML = state.customTemplates
        .map(
          (tpl) => `
          <div class="template-card">
            <span class="template-cat">Personalizada · ${escapeHtml(tpl.mode.toUpperCase())}</span>
            <div class="template-name">${escapeHtml(tpl.name)}</div>
            <div style="display:flex;gap:6px;margin-top:4px;">
              <button type="button" class="btn btn-sm btn-primary" style="flex:1;" data-use-custom="${tpl.id}">Cargar</button>
              <button type="button" class="btn btn-sm btn-danger-ghost" data-del-custom="${tpl.id}">Eliminar</button>
            </div>
          </div>
        `,
        )
        .join('');
    }
  }

  function saveCustomTemplatesStore() {
    const serialized = JSON.stringify(state.customTemplates);
    safeStorageSet(STORAGE_KEYS.TEMPLATES, serialized);
    if (typeof api.persistDataSynced === 'function' && !state.isStandalone) {
      api.persistDataSynced(serialized, 'templates_v11').catch(() => {});
    }
  }

  /* ========================================================================
     Ejecución de Importación Masiva, Recuperación y Deshacer
     ======================================================================== */
  async function runImport(resumeIds = []) {
    if (state.isImporting || !state.validation?.summary?.canImport) return;

    state.isImporting = true;
    el.progressWrap.hidden = false;
    el.progressFill.style.width = '3%';
    el.progressLabel.textContent = 'Verificando sincronización y preparando lote…';
    el.progressPct.textContent = '0%';
    renderImportBar();

    const sigAtStart = getBatchSignature();

    const report = await executeBulkImport(api, state.drafts, state.validation, {
      autoCreateProjects: el.optAutoCreateProjects.checked,
      autoCreateTags: el.optAutoCreateTags.checked,
      existingProjects: state.projects,
      existingTags: state.tags,
      duplicatePolicy: el.duplicatePolicySelect.value,
      checkLiveDuplicates: true,
      alreadyImportedDraftIds: resumeIds,
      onProgress: ({ current, total, label }) => {
        const pct = total > 0 ? Math.round((current / total) * 100) : 100;
        el.progressFill.style.width = `${pct}%`;
        el.progressPct.textContent = `${pct}%`;
        el.progressLabel.textContent = label || 'Importando…';
      },
      onCheckpoint: (cp) => {
        const checkpointData = {
          drafts: state.drafts,
          importedDraftIds: cp.importedDraftIds,
          createdTaskIds: cp.createdTaskIds,
          remainingCount: cp.remainingCount,
          savedAt: Date.now(),
        };
        safeStorageSet(STORAGE_KEYS.RECOVERY, JSON.stringify(checkpointData));
      },
    });

    state.isImporting = false;
    state.lastReport = report;
    el.progressWrap.hidden = true;

    if (report.success) {
      state.failedBatchSignature = null;
      state.recoveryCheckpoint = null;
      safeStorageRemove(STORAGE_KEYS.RECOVERY);
      renderRecoveryBanner();

      // Conservar únicamente las tareas que el usuario dejó desmarcadas (pendientes).
      // Si todo el lote fue importado/omitido, limpiar borrador local y remoto por completo.
      const importedSet = new Set(report.importedDraftIds || []);
      const valMap = new Map((state.validation?.items || []).map((v) => [v.id, v]));
      const remainingPending = state.drafts.filter((t) => {
        if (importedSet.has(t.id)) return false;
        if (valMap.get(t.id)?.willSkipAsDuplicate) return false;
        return !t.selected;
      });

      if (remainingPending.length > 0) {
        state.drafts = remainingPending;
        el.rawInput.value = serializeDraftsToText(remainingPending);
        updateInputStatsText();
        scheduleAutosave();
      } else {
        state.drafts = [];
        state.globalErrors = [];
        el.rawInput.value = '';
        updateInputStatsText();
        await clearPersistedDraft();
      }

      if (typeof api.showSnack === 'function') {
        try {
          api.showSnack({
            msg: `Bulk Add Tasks Pro: ${report.createdTasksCount} tarea(s) y ${report.createdSubtasksCount} subtarea(s) importadas.`,
            type: 'SUCCESS',
          });
        } catch {
          // Ignorar error de snack
        }
      }
      await loadSpContext();
    } else {
      state.failedBatchSignature = sigAtStart;
      if (typeof api.showSnack === 'function') {
        try {
          api.showSnack({
            msg: `Importación detenida: ${report.errorMessage}`,
            type: 'ERROR',
          });
        } catch {
          // Ignorar
        }
      }
      revalidateAndRender();
    }
  }

  async function handleUndoImport() {
    const rep = state.lastReport;
    if (!rep || !rep.createdTaskIds?.length || state.isImporting) return;

    state.isImporting = true;
    el.progressWrap.hidden = false;
    el.progressLabel.textContent = 'Deshaciendo importación…';
    el.progressPct.textContent = '0%';
    renderImportBar();

    const undoRes = await undoBulkImport(api, rep.createdTaskIds, ({ current, total }) => {
      const pct = total > 0 ? Math.round((current / total) * 100) : 100;
      el.progressFill.style.width = `${pct}%`;
      el.progressPct.textContent = `${pct}%`;
    });

    state.isImporting = false;
    el.progressWrap.hidden = true;
    state.lastReport = {
      undone: true,
      undoneDeletedCount: undoRes.deletedCount,
    };

    if (typeof api.showSnack === 'function') {
      try {
        api.showSnack({
          msg: `Se deshizo la importación (${undoRes.deletedCount} tarea(s) eliminadas).`,
          type: 'INFO',
        });
      } catch {
        // Ignorar
      }
    }

    await loadSpContext();
  }

  /* ========================================================================
     Eventos e Interacciones
     ======================================================================== */
  function setMobilePane(pane) {
    state.mobilePane = pane;
    el.workspaceGrid.setAttribute('data-mobile-pane', pane);
    el.mobileTabInput.classList.toggle('active', pane === 'input');
    el.mobileTabPreview.classList.toggle('active', pane === 'preview');
  }

  // Selector de modo Texto / Texto IA / CSV / JSON
  document.querySelectorAll('.segmented-btn[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setInputMode(btn.getAttribute('data-mode'), true));
  });

  // Chips de sintaxis rápida
  el.syntaxBar.addEventListener('click', (e) => {
    const chip = e.target.closest('.syntax-chip');
    if (!chip) return;
    const insertText = chip.getAttribute('data-insert').replace(/\\n/g, '\n');
    const ta = el.rawInput;
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    ta.value = ta.value.slice(0, start) + insertText + ta.value.slice(end);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = start + insertText.length;
    parseFromRawInput();
  });

  let parseTimer = null;
  el.rawInput.addEventListener('input', () => {
    clearTimeout(parseTimer);
    parseTimer = setTimeout(() => parseFromRawInput(true), 180);
  });

  el.rawInput.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      parseFromRawInput(true);
    }
  });

  el.btnParseNow.addEventListener('click', () => parseFromRawInput(true));

  el.btnLoadExample.addEventListener('click', () => {
    el.rawInput.value = getFormatExample(state.mode, state.todayStr);
    parseFromRawInput(true);
  });

  el.btnClearInput.addEventListener('click', async () => {
    el.rawInput.value = '';
    state.drafts = [];
    state.globalErrors = [];
    state.lastReport = null;
    state.failedBatchSignature = null;
    state.expandedSubtasks.clear();
    await clearPersistedDraft();
    parseFromRawInput(false);
  });

  // Importación de archivo local
  function handleImportedFile(file) {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (ext === 'csv') setInputMode('csv', false);
    else if (ext === 'json') setInputMode('json', false);
    else if (ext === 'md') setInputMode('ai', false);
    else setInputMode('text', false);

    const reader = new FileReader();
    reader.onload = () => {
      el.rawInput.value = String(reader.result ?? '');
      parseFromRawInput(true);
    };
    reader.readAsText(file, 'utf-8');
  }

  el.btnUploadFile.addEventListener('click', () => el.fileInput.click());
  el.fileInput.addEventListener('change', (e) => {
    handleImportedFile(e.target.files?.[0]);
    el.fileInput.value = '';
  });

  el.dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.dropzone.classList.add('drag-over');
  });
  el.dropzone.addEventListener('dragleave', () => el.dropzone.classList.remove('drag-over'));
  el.dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    el.dropzone.classList.remove('drag-over');
    handleImportedFile(e.dataTransfer?.files?.[0]);
  });

  el.btnExportDraft.addEventListener('click', () => {
    const clean = state.drafts.map((t) => ({
      title: t.title,
      project: t.projectName || undefined,
      tags: t.tags?.length ? t.tags : undefined,
      priority: t.priority || undefined,
      dueDate: t.dueDate || undefined,
      dueTime: t.dueTime || undefined,
      reminder: t.reminderSpec || undefined,
      deadlineDate: t.deadlineDate || undefined,
      deadlineTime: t.deadlineTime || undefined,
      deadlineReminder: t.deadlineReminderSpec || undefined,
      estimate: t.timeEstimateMs > 0 ? formatDurationMs(t.timeEstimateMs) : undefined,
      notes: t.notes || undefined,
      repeat: t.repeat || undefined,
      isDone: t.isDone || undefined,
      subtasks: t.subtasks?.length
        ? t.subtasks.map((s) => ({
            title: s.title,
            dueDate: s.dueDate || undefined,
            estimate: s.timeEstimateMs > 0 ? formatDurationMs(s.timeEstimateMs) : undefined,
            notes: s.notes || undefined,
          }))
        : undefined,
    }));
    const blob = new Blob([JSON.stringify({ tasks: clean }, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bulk-tasks-pro-${state.todayStr}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  // Opciones avanzadas
  [el.defaultProjectSelect, el.defaultTagsInput, el.optStripBullets].forEach((node) =>
    node.addEventListener('change', () => parseFromRawInput(true)),
  );
  [el.duplicatePolicySelect, el.optAutoCreateProjects, el.optAutoCreateTags].forEach((node) =>
    node.addEventListener('change', () => {
      revalidateAndRender();
      scheduleAutosave();
    }),
  );
  el.optCheckArchived.addEventListener('change', () => {
    loadSpContext();
    scheduleAutosave();
  });
  el.optAutoSaveDraft.addEventListener('change', async () => {
    state.autoSaveEnabled = Boolean(el.optAutoSaveDraft.checked);
    savePreferences();
    if (!state.autoSaveEnabled) {
      await clearPersistedDraft();
    } else if (el.rawInput.value.trim()) {
      scheduleAutosave();
    }
  });

  // Filtros vista previa
  document.querySelectorAll('.filter-pill[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.getAttribute('data-filter');
      state.visibleLimit = PREVIEW_PAGE_SIZE;
      document.querySelectorAll('.filter-pill[data-filter]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderPreviewList();
    });
  });

  el.btnLoadMore.addEventListener('click', () => {
    state.visibleLimit += PREVIEW_PAGE_SIZE;
    renderPreviewList();
  });

  el.btnSelectAll.addEventListener('click', () => {
    const allSelected = state.drafts.every((t) => t.selected);
    state.drafts.forEach((t) => {
      t.selected = !allSelected;
    });
    revalidateAndRender();
  });

  el.btnRefreshSP.addEventListener('click', loadSpContext);

  // Acciones de barra masiva
  el.btnBulkEditOpen.addEventListener('click', openBulkModal);
  el.btnBulkQuickPrio.addEventListener('click', openBulkModal);
  el.btnBulkQuickDate.addEventListener('click', () => {
    openCalendarPicker({
      title: 'Fecha y hora para tareas seleccionadas',
      initialDate: state.todayStr,
      initialTime: '',
      onConfirm: (date, time) => {
        for (const t of state.drafts) {
          if (!t.selected) continue;
          t.dueDate = date;
          t.dueTime = time;
        }
        revalidateAndRender();
        syncRawInputFromDrafts();
      },
    });
  });
  el.btnBulkDuplicate.addEventListener('click', () => {
    const copies = [];
    for (const orig of state.drafts) {
      if (!orig.selected) continue;
      copies.push(
        createEmptyTaskDraft({
          ...orig,
          id: undefined,
          subtasks: (orig.subtasks || []).map((s) => createEmptySubtaskDraft({ ...s, id: undefined })),
        }),
      );
    }
    state.drafts.push(...copies);
    revalidateAndRender();
    syncRawInputFromDrafts();
  });
  el.btnBulkDelete.addEventListener('click', () => {
    state.drafts = state.drafts.filter((t) => !t.selected);
    revalidateAndRender();
    syncRawInputFromDrafts();
  });

  // Menú flotante de 3 puntos para acciones secundarias de cada tarjeta
  function closeCardMenu() {
    state.openMenuTaskId = null;
    el.cardActionMenu.hidden = true;
  }

  function openCardMenu(taskId, anchorEl) {
    if (state.openMenuTaskId === taskId && !el.cardActionMenu.hidden) {
      closeCardMenu();
      return;
    }
    state.openMenuTaskId = taskId;
    const menu = el.cardActionMenu;
    menu.hidden = false;
    const rect = anchorEl.getBoundingClientRect();
    const menuW = menu.offsetWidth || 180;
    const menuH = menu.offsetHeight || 220;
    const left = Math.max(8, Math.min(rect.right - menuW, window.innerWidth - menuW - 8));
    const top =
      rect.bottom + menuH + 8 <= window.innerHeight
        ? rect.bottom + 4
        : Math.max(8, rect.top - menuH - 4);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  function runCardAction(action, taskId) {
    if (!taskId) return;
    if (action === 'edit') {
      openVisualEditor(taskId);
    } else if (action === 'move-up') {
      const idx = state.drafts.findIndex((t) => t.id === taskId);
      if (idx > 0) {
        const [moved] = state.drafts.splice(idx, 1);
        state.drafts.splice(idx - 1, 0, moved);
        revalidateAndRender();
        syncRawInputFromDrafts();
      }
    } else if (action === 'move-down') {
      const idx = state.drafts.findIndex((t) => t.id === taskId);
      if (idx >= 0 && idx < state.drafts.length - 1) {
        const [moved] = state.drafts.splice(idx, 1);
        state.drafts.splice(idx + 1, 0, moved);
        revalidateAndRender();
        syncRawInputFromDrafts();
      }
    } else if (action === 'dup') {
      const idx = state.drafts.findIndex((t) => t.id === taskId);
      if (idx >= 0) {
        const orig = state.drafts[idx];
        const copy = createEmptyTaskDraft({
          ...orig,
          id: undefined,
          subtasks: (orig.subtasks || []).map((s) => createEmptySubtaskDraft({ ...s, id: undefined })),
        });
        state.drafts.splice(idx + 1, 0, copy);
        revalidateAndRender();
        syncRawInputFromDrafts();
      }
    } else if (action === 'delete') {
      state.drafts = state.drafts.filter((t) => t.id !== taskId);
      revalidateAndRender();
      syncRawInputFromDrafts();
    }
  }

  el.cardActionMenu.addEventListener('click', (e) => {
    const item = e.target.closest('[data-menu-action]');
    if (!item) return;
    const act = item.getAttribute('data-menu-action');
    const tid = state.openMenuTaskId;
    closeCardMenu();
    runCardAction(act, tid);
  });

  document.addEventListener('click', (e) => {
    if (el.cardActionMenu.hidden) return;
    if (!e.target.closest('#cardActionMenu') && !e.target.closest('[data-action="open-card-menu"]')) {
      closeCardMenu();
    }
  });
  window.addEventListener('scroll', closeCardMenu, true);
  window.addEventListener('resize', closeCardMenu);

  // Delegación de eventos en lista de vista previa (clics + expandir subtareas + menú 3 puntos)
  el.previewList.addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.getAttribute('data-action');
    const taskId = actionEl.getAttribute('data-task-id');
    const subId = actionEl.getAttribute('data-sub-id');

    if (action === 'open-card-menu') {
      e.stopPropagation();
      openCardMenu(taskId, actionEl);
    } else if (action === 'toggle-subtasks') {
      const isDesktopDefault = typeof window !== 'undefined' && window.innerWidth > 640;
      const currentlyExpanded =
        state.expandedSubtasks.has(taskId) ||
        (isDesktopDefault && !state.expandedSubtasks.has(`__collapsed:${taskId}`));
      if (currentlyExpanded) {
        state.expandedSubtasks.delete(taskId);
        state.expandedSubtasks.add(`__collapsed:${taskId}`);
      } else {
        state.expandedSubtasks.delete(`__collapsed:${taskId}`);
        state.expandedSubtasks.add(taskId);
      }
      renderPreviewList();
    } else if (action === 'edit-task') {
      openVisualEditor(taskId);
    } else if (action === 'move-sub-up' || action === 'move-sub-down') {
      const parent = state.drafts.find((t) => t.id === taskId);
      if (!parent) return;
      const sIdx = parent.subtasks.findIndex((s) => s.id === subId);
      const targetIdx = action === 'move-sub-up' ? sIdx - 1 : sIdx + 1;
      if (sIdx >= 0 && targetIdx >= 0 && targetIdx < parent.subtasks.length) {
        const [moved] = parent.subtasks.splice(sIdx, 1);
        parent.subtasks.splice(targetIdx, 0, moved);
        revalidateAndRender();
        syncRawInputFromDrafts();
      }
    } else if (action === 'delete-sub') {
      const parent = state.drafts.find((t) => t.id === taskId);
      if (parent) {
        parent.subtasks = parent.subtasks.filter((s) => s.id !== subId);
        revalidateAndRender();
        syncRawInputFromDrafts();
      }
    }
  });

  el.previewList.addEventListener('change', (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.getAttribute('data-action');
    const taskId = actionEl.getAttribute('data-task-id');
    const subId = actionEl.getAttribute('data-sub-id');

    if (action === 'toggle-task') {
      const task = state.drafts.find((t) => t.id === taskId);
      if (task) {
        task.selected = Boolean(actionEl.checked);
        revalidateAndRender();
      }
    } else if (action === 'toggle-sub') {
      const task = state.drafts.find((t) => t.id === taskId);
      const sub = task?.subtasks?.find((s) => s.id === subId);
      if (sub) {
        sub.selected = Boolean(actionEl.checked);
        revalidateAndRender();
      }
    }
  });

  // Drag & Drop nativo para reordenar tareas en vista previa
  el.previewList.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.task-card');
    if (!card) return;
    state.dragTaskId = card.getAttribute('data-task-id');
    card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
  });

  el.previewList.addEventListener('dragend', () => {
    state.dragTaskId = null;
    el.previewList.querySelectorAll('.task-card').forEach((c) => {
      c.classList.remove('dragging', 'drag-target-top', 'drag-target-bottom');
    });
  });

  el.previewList.addEventListener('dragover', (e) => {
    if (!state.dragTaskId) return;
    e.preventDefault();
    const card = e.target.closest('.task-card');
    if (!card || card.getAttribute('data-task-id') === state.dragTaskId) return;
    el.previewList.querySelectorAll('.task-card').forEach((c) => {
      c.classList.remove('drag-target-top', 'drag-target-bottom');
    });
    const rect = card.getBoundingClientRect();
    const isTop = e.clientY < rect.top + rect.height / 2;
    card.classList.add(isTop ? 'drag-target-top' : 'drag-target-bottom');
  });

  el.previewList.addEventListener('drop', (e) => {
    if (!state.dragTaskId) return;
    e.preventDefault();
    const card = e.target.closest('.task-card');
    if (!card) return;
    const targetId = card.getAttribute('data-task-id');
    if (!targetId || targetId === state.dragTaskId) return;

    const fromIdx = state.drafts.findIndex((t) => t.id === state.dragTaskId);
    let toIdx = state.drafts.findIndex((t) => t.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;

    const rect = card.getBoundingClientRect();
    const insertAfter = e.clientY >= rect.top + rect.height / 2;
    const [moved] = state.drafts.splice(fromIdx, 1);
    toIdx = state.drafts.findIndex((t) => t.id === targetId);
    state.drafts.splice(insertAfter ? toIdx + 1 : toIdx, 0, moved);
    state.dragTaskId = null;
    revalidateAndRender();
  });

  // Banner de reporte (Cerrar / Deshacer importación)
  el.importReportContainer.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="dismiss-report"]')) {
      state.lastReport = null;
      renderImportReport();
    } else if (e.target.closest('[data-action="undo-import"]')) {
      handleUndoImport();
    }
  });

  // Banner de recuperación
  el.recoveryBannerContainer.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="resume-recovery"]')) {
      const rec = state.recoveryCheckpoint;
      if (!rec) return;
      state.drafts = rec.drafts;
      state.globalErrors = [];
      revalidateAndRender();
      runImport(rec.importedDraftIds || []);
    } else if (e.target.closest('[data-action="discard-recovery"]')) {
      state.recoveryCheckpoint = null;
      safeStorageRemove(STORAGE_KEYS.RECOVERY);
      renderRecoveryBanner();
    }
  });

  // Cabecera y móvil
  el.btnNewVisualTask.addEventListener('click', () => openVisualEditor(null));
  el.btnRunImport.addEventListener('click', () => runImport([]));
  el.mobileTabInput.addEventListener('click', () => setMobilePane('input'));
  el.mobileTabPreview.addEventListener('click', () => setMobilePane('preview'));
  el.standaloneThemeSelect.addEventListener('change', (e) => applyStandaloneTheme(e.target.value));

  // Editor Visual eventos
  el.btnCloseTaskModal.addEventListener('click', closeVisualEditor);
  el.btnCancelTaskModal.addEventListener('click', closeVisualEditor);
  el.btnSaveTaskModal.addEventListener('click', saveVisualEditor);
  el.btnPickDueCal.addEventListener('click', () => {
    openCalendarPicker({
      title: 'Fecha y hora planificada',
      initialDate: el.edDueDate.value,
      initialTime: el.edDueTime.value,
      onConfirm: (d, t) => {
        el.edDueDate.value = d;
        el.edDueTime.value = t;
      },
    });
  });
  el.btnPickDeadlineCal.addEventListener('click', () => {
    openCalendarPicker({
      title: 'Fecha y hora límite',
      initialDate: el.edDeadlineDate.value,
      initialTime: el.edDeadlineTime.value,
      onConfirm: (d, t) => {
        el.edDeadlineDate.value = d;
        el.edDeadlineTime.value = t;
      },
    });
  });
  el.edPriorityGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.prio-btn');
    if (!btn) return;
    const val = btn.getAttribute('data-prio');
    modalPriority = val ? Number(val) : null;
    updateModalPriorityUI();
  });
  el.edRepeatType.addEventListener('change', updateRepeatCustomVisibility);
  el.edRepeatCycle.addEventListener('change', updateRepeatCustomVisibility);
  el.edWeekdaysGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.weekday-btn');
    if (btn) btn.classList.toggle('active');
  });
  el.btnAddSubtaskRow.addEventListener('click', () => {
    modalSubtasks = collectModalSubtasks();
    modalSubtasks.push(createEmptySubtaskDraft({ title: '' }));
    renderModalSubtasks();
    const inputs = el.edSubtasksList.querySelectorAll('.sub-title-input');
    inputs[inputs.length - 1]?.focus();
  });
  el.edSubtasksList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-sub-idx]');
    if (!btn) return;
    const idx = Number(btn.getAttribute('data-remove-sub-idx'));
    modalSubtasks = collectModalSubtasks();
    modalSubtasks.splice(idx, 1);
    renderModalSubtasks();
  });

  // Modal Configuración Masiva eventos
  el.btnCloseBulkModal.addEventListener('click', () => (el.bulkModalBackdrop.hidden = true));
  el.btnCancelBulkModal.addEventListener('click', () => (el.bulkModalBackdrop.hidden = true));
  el.btnApplyBulkModal.addEventListener('click', applyBulkChanges);
  el.btnBulkPickDueCal.addEventListener('click', () => {
    openCalendarPicker({
      title: 'Fecha planificada para el lote',
      initialDate: el.bulkDueDate.value,
      initialTime: el.bulkDueTime.value,
      onConfirm: (d, t) => {
        el.bulkDueDate.value = d;
        el.bulkDueTime.value = t;
      },
    });
  });
  el.btnBulkPickDeadlineCal.addEventListener('click', () => {
    openCalendarPicker({
      title: 'Fecha límite para el lote',
      initialDate: el.bulkDeadlineDate.value,
      initialTime: el.bulkDeadlineTime.value,
      onConfirm: (d, t) => {
        el.bulkDeadlineDate.value = d;
        el.bulkDeadlineTime.value = t;
      },
    });
  });

  // Modal Calendario Interactivo eventos
  el.btnCloseCalModal.addEventListener('click', () => (el.calendarModalBackdrop.hidden = true));
  el.btnCancelCalModal.addEventListener('click', () => (el.calendarModalBackdrop.hidden = true));
  el.btnCalPrev.addEventListener('click', () => {
    calState.viewMonth -= 1;
    if (calState.viewMonth < 0) {
      calState.viewMonth = 11;
      calState.viewYear -= 1;
    }
    renderCalendarGrid();
  });
  el.btnCalNext.addEventListener('click', () => {
    calState.viewMonth += 1;
    if (calState.viewMonth > 11) {
      calState.viewMonth = 0;
      calState.viewYear += 1;
    }
    renderCalendarGrid();
  });
  el.calDaysGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cal-iso]');
    if (!btn) return;
    calState.selectedDate = btn.getAttribute('data-cal-iso');
    const [y, m] = calState.selectedDate.split('-').map(Number);
    calState.viewYear = y;
    calState.viewMonth = m - 1;
    renderCalendarGrid();
  });
  el.calendarModalBackdrop.addEventListener('click', (e) => {
    const presetBtn = e.target.closest('[data-cal-preset]');
    if (!presetBtn) return;
    const preset = presetBtn.getAttribute('data-cal-preset');
    if (preset === 'clear') {
      calState.selectedDate = '';
      calState.selectedTime = '';
      el.calCustomTime.value = '';
    } else if (preset === 'today') {
      calState.selectedDate = state.todayStr;
    } else if (preset === 'tomorrow') {
      calState.selectedDate = addDaysToIsoDate(state.todayStr, 1);
    } else if (preset === 'week') {
      calState.selectedDate = addDaysToIsoDate(state.todayStr, 7);
    } else if (preset === 'monday') {
      const [y, m, d] = state.todayStr.split('-').map(Number);
      const base = new Date(y, m - 1, d);
      const diff = (1 - base.getDay() + 7) % 7 || 7;
      calState.selectedDate = addDaysToIsoDate(state.todayStr, diff);
    }
    if (calState.selectedDate) {
      const [y, m] = calState.selectedDate.split('-').map(Number);
      calState.viewYear = y;
      calState.viewMonth = m - 1;
    }
    renderCalendarGrid();
    renderCalendarTimeChips();
  });
  el.calTimeChips.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cal-time]');
    if (!chip) return;
    calState.selectedTime = chip.getAttribute('data-cal-time');
    el.calCustomTime.value = calState.selectedTime;
    renderCalendarTimeChips();
  });
  el.calCustomTime.addEventListener('input', (e) => {
    calState.selectedTime = e.target.value;
    renderCalendarTimeChips();
  });
  el.btnConfirmCalModal.addEventListener('click', () => {
    if (typeof calState.onConfirm === 'function') {
      calState.onConfirm(calState.selectedDate, calState.selectedTime);
    }
    el.calendarModalBackdrop.hidden = true;
  });

  // Modal Plantillas eventos
  el.btnTemplates.addEventListener('click', () => {
    renderTemplatesModal();
    el.templatesModalBackdrop.hidden = false;
  });
  el.btnCloseTemplatesModal.addEventListener('click', () => (el.templatesModalBackdrop.hidden = true));
  el.btnOkTemplatesModal.addEventListener('click', () => (el.templatesModalBackdrop.hidden = true));
  el.btnSaveCurrentTemplate.addEventListener('click', () => {
    const name = el.newTemplateNameInput.value.trim();
    const content = el.rawInput.value.trim();
    if (!name || !content) return;
    state.customTemplates.unshift({
      id: createDraftId('tpl'),
      name,
      mode: state.mode,
      content,
    });
    saveCustomTemplatesStore();
    el.newTemplateNameInput.value = '';
    renderTemplatesModal();
  });
  el.templatesModalBackdrop.addEventListener('click', (e) => {
    const useBuiltIn = e.target.closest('[data-use-builtin]');
    if (useBuiltIn) {
      const tpl = getBuiltInTemplates(state.todayStr).find(
        (t) => t.id === useBuiltIn.getAttribute('data-use-builtin'),
      );
      if (tpl) {
        setInputMode(tpl.mode, false);
        el.rawInput.value = tpl.content;
        parseFromRawInput(true);
        el.templatesModalBackdrop.hidden = true;
      }
      return;
    }
    const useCustom = e.target.closest('[data-use-custom]');
    if (useCustom) {
      const tpl = state.customTemplates.find(
        (t) => t.id === useCustom.getAttribute('data-use-custom'),
      );
      if (tpl) {
        setInputMode(tpl.mode || 'text', false);
        el.rawInput.value = tpl.content;
        parseFromRawInput(true);
        el.templatesModalBackdrop.hidden = true;
      }
      return;
    }
    const delCustom = e.target.closest('[data-del-custom]');
    if (delCustom) {
      const id = delCustom.getAttribute('data-del-custom');
      state.customTemplates = state.customTemplates.filter((t) => t.id !== id);
      saveCustomTemplatesStore();
      renderTemplatesModal();
    }
  });

  // Modal Guía + Ejemplos Interactivos
  el.btnSyntaxHelp.addEventListener('click', () => (el.helpModalBackdrop.hidden = false));
  el.btnCloseHelpModal.addEventListener('click', () => (el.helpModalBackdrop.hidden = true));
  el.btnOkHelpModal.addEventListener('click', () => (el.helpModalBackdrop.hidden = true));
  el.helpModalBackdrop.addEventListener('click', (e) => {
    const tryBtn = e.target.closest('[data-try-example]');
    if (!tryBtn) return;
    const mode = tryBtn.getAttribute('data-try-example');
    setInputMode(mode, false);
    el.rawInput.value = getFormatExample(mode, state.todayStr);
    parseFromRawInput(true);
    el.helpModalBackdrop.hidden = true;
  });

  // Cerrar modales con Escape (respetando prioridad de calendario encima)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!el.calendarModalBackdrop.hidden) el.calendarModalBackdrop.hidden = true;
    else if (!el.taskModalBackdrop.hidden) closeVisualEditor();
    else if (!el.bulkModalBackdrop.hidden) el.bulkModalBackdrop.hidden = true;
    else if (!el.templatesModalBackdrop.hidden) el.templatesModalBackdrop.hidden = true;
    else if (!el.helpModalBackdrop.hidden) el.helpModalBackdrop.hidden = true;
  });

  // Inicialización
  detectHostTheme();
  loadSpContext().then(() => restorePersistedState());
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
}
