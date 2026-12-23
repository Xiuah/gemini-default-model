(function () {
  'use strict';

  const config = window.GDM && window.GDM.config;
  const i18n = window.GDM && window.GDM.i18n;
  if (!config || !i18n) return;

  const geminiEnabledEl = document.getElementById('geminiEnabled');
  const googleAiModeEnabledEl = document.getElementById('googleAiModeEnabled');
  const targetModelEl = document.getElementById('targetModel');
  const resetModelBtn = document.getElementById('resetModelBtn');
  const thinkingLevelEl = document.getElementById('geminiThinkingLevel');
  const scannedListEl = document.getElementById('scannedModelsList');
  const scannedEmptyHintEl = document.getElementById('scannedEmptyHint');
  const saveStatusEl = document.getElementById('saveStatus');
  const langToggleBtn = document.getElementById('langToggleBtn');
  const logsCountBadgeEl = document.getElementById('logsCountBadge');
  const recentLogsListEl = document.getElementById('recentLogsList');
  const copyLogsBtn = document.getElementById('copyLogsBtn');
  const clearLogsBtn = document.getElementById('clearLogsBtn');

  let currentModels = [];
  let currentLogs = [];
  let currentLanguage = 'auto';
  let inputDebounceTimer = null;
  let statusResetTimer = null;

  function tr(key, vars) {
    return i18n.t(key, vars, currentLanguage);
  }

  function applyTranslations() {
    const resolved = i18n.resolveLocale(currentLanguage);
    document.documentElement.lang = resolved === 'zh_CN' ? 'zh-CN' : 'en';

    for (const el of document.querySelectorAll('[data-i18n]')) {
      const key = el.getAttribute('data-i18n');
      el.textContent = tr(key);
    }
    for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
      const key = el.getAttribute('data-i18n-placeholder');
      el.setAttribute('placeholder', tr(key));
    }

    if (langToggleBtn) {
      langToggleBtn.textContent = resolved === 'zh_CN' ? 'EN' : '中文';
      langToggleBtn.title = tr('langSwitchTitle');
    }

    renderScannedModels(currentModels, targetModelEl.value);
    renderRecentLogs(currentLogs);
  }

  function setStatusKey(key) {
    if (!saveStatusEl) return;
    saveStatusEl.textContent = tr(key);
    if (statusResetTimer) clearTimeout(statusResetTimer);
    if (key === 'statusSaved' || key === 'statusCopied') {
      statusResetTimer = setTimeout(() => {
        saveStatusEl.textContent = tr('statusSynced');
      }, 1500);
    }
  }

  function renderScannedModels(models, activeModel) {
    currentModels = models;
    scannedListEl.textContent = '';

    if (!models || models.length === 0) {
      scannedEmptyHintEl.classList.remove('hidden');
      return;
    }

    scannedEmptyHintEl.classList.add('hidden');
    const activeLower = (activeModel || '').trim().toLowerCase();

    for (const name of models) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip' + (name.toLowerCase() === activeLower ? ' active' : '');
      chip.setAttribute('role', 'listitem');
      chip.textContent = name;
      chip.title = tr('chipTitle', { model: name });
      chip.addEventListener('click', () => {
        targetModelEl.value = name;
        persistSettings({ targetModel: name });
      });
      scannedListEl.appendChild(chip);
    }
  }

  async function persistSettings(partial) {
    try {
      setStatusKey('statusSaving');
      const saved = await config.saveSettings(partial);
      currentLanguage = saved.language;
      renderScannedModels(currentModels, saved.targetModel);
      setStatusKey('statusSaved');
    } catch (_err) {
      setStatusKey('statusSaveFailed');
    }
  }

  function formatLogTime(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      const pad = (n) => String(n).padStart(2, '0');
      return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    } catch (_err) {
      return '';
    }
  }

  function renderRecentLogs(logs) {
    currentLogs = Array.isArray(logs) ? logs : [];
    if (logsCountBadgeEl) {
      logsCountBadgeEl.textContent = String(currentLogs.length);
    }
    if (!recentLogsListEl) return;
    recentLogsListEl.textContent = '';

    if (currentLogs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-hint';
      empty.textContent = tr('logsEmpty');
      recentLogsListEl.appendChild(empty);
      return;
    }

    for (const item of currentLogs) {
      const row = document.createElement('div');
      row.className = 'log-item' + (item.level === 'warn' || item.level === 'error' ? ' warn' : '');

      const meta = document.createElement('div');
      meta.className = 'log-meta';
      const siteLabel = item.site === 'gemini' ? 'Gemini' : 'Google AI';
      meta.textContent = `${formatLogTime(item.time)} · ${siteLabel} · ${item.event}`;

      const detail = document.createElement('div');
      const parts = [];
      if (item.message) parts.push(item.message);
      else if (item.targetModel) parts.push(tr('logTargetPrefix', { model: item.targetModel }));
      if (item.buttonText) parts.push(tr('logButtonPrefix', { button: item.buttonText }));
      if (Array.isArray(item.visibleItems) && item.visibleItems.length > 0) {
        parts.push(
          tr('logItemsPrefix', {
            count: item.visibleItems.length,
            items: item.visibleItems.slice(0, 4).join(' / '),
          })
        );
      }
      detail.textContent = parts.join(' | ') || item.event;

      row.appendChild(meta);
      row.appendChild(detail);
      recentLogsListEl.appendChild(row);
    }
  }

  async function init() {
    const [settings, scannedData, recentLogs] = await Promise.all([
      config.loadSettings(),
      config.loadScannedModels(),
      config.loadRecentLogs(),
    ]);

    currentLanguage = settings.language || 'auto';
    geminiEnabledEl.checked = settings.geminiEnabled;
    googleAiModeEnabledEl.checked = settings.googleAiModeEnabled;
    targetModelEl.value = settings.targetModel;
    thinkingLevelEl.value = settings.geminiThinkingLevel;

    currentModels = config.getMergedScannedModels(scannedData);
    currentLogs = recentLogs;
    applyTranslations();
  }

  if (langToggleBtn) {
    langToggleBtn.addEventListener('click', () => {
      const resolved = i18n.resolveLocale(currentLanguage);
      const nextLang = resolved === 'zh_CN' ? 'en' : 'zh_CN';
      currentLanguage = nextLang;
      applyTranslations();
      persistSettings({ language: nextLang });
    });
  }

  geminiEnabledEl.addEventListener('change', () => {
    persistSettings({ geminiEnabled: geminiEnabledEl.checked });
  });

  googleAiModeEnabledEl.addEventListener('change', () => {
    persistSettings({ googleAiModeEnabled: googleAiModeEnabledEl.checked });
  });

  thinkingLevelEl.addEventListener('change', () => {
    persistSettings({ geminiThinkingLevel: thinkingLevelEl.value });
  });

  targetModelEl.addEventListener('input', () => {
    if (inputDebounceTimer) clearTimeout(inputDebounceTimer);
    const val = targetModelEl.value.trim();
    renderScannedModels(currentModels, val);
    if (!val) return;
    inputDebounceTimer = setTimeout(() => {
      persistSettings({ targetModel: val });
    }, 300);
  });

  targetModelEl.addEventListener('blur', () => {
    const normalized = config.normalizeTargetModel(targetModelEl.value);
    targetModelEl.value = normalized;
    persistSettings({ targetModel: normalized });
  });

  resetModelBtn.addEventListener('click', () => {
    targetModelEl.value = config.DEFAULT_SETTINGS.targetModel;
    persistSettings({ targetModel: config.DEFAULT_SETTINGS.targetModel });
  });

  if (copyLogsBtn) {
    copyLogsBtn.addEventListener('click', async () => {
      try {
        const text = JSON.stringify(currentLogs, null, 2);
        await navigator.clipboard.writeText(text);
        setStatusKey('statusCopied');
      } catch (_err) {
        setStatusKey('statusCopyFailed');
      }
    });
  }

  if (clearLogsBtn) {
    clearLogsBtn.addEventListener('click', async () => {
      await config.clearRecentLogs();
      renderRecentLogs([]);
    });
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes[config.SCANNED_MODELS_STORAGE_KEY]) {
        const next = config.getMergedScannedModels(
          changes[config.SCANNED_MODELS_STORAGE_KEY].newValue
        );
        renderScannedModels(next, targetModelEl.value);
      }
      if (areaName === 'local' && changes[config.RECENT_LOGS_STORAGE_KEY]) {
        renderRecentLogs(changes[config.RECENT_LOGS_STORAGE_KEY].newValue);
      }
    });
  }

  init();
})();
