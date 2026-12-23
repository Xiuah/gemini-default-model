(function (root) {
  'use strict';

  const GDM = (root.GDM = root.GDM || {});

  const SETTINGS_STORAGE_KEY = 'gdm_settings';
  const SCANNED_MODELS_STORAGE_KEY = 'gdm_scanned_models';
  const RECENT_LOGS_STORAGE_KEY = 'gdm_recent_logs';
  const MAX_RECENT_LOGS = 40;

  const DEFAULT_SETTINGS = Object.freeze({
    geminiEnabled: true,
    googleAiModeEnabled: true,
    targetModel: 'Neon',
    geminiThinkingLevel: 'medium',
    language: 'auto',
  });

  const THINKING_LEVELS = Object.freeze({
    low: Object.freeze({ key: 'low', labelZh: '低', labelEn: 'Low', aliases: ['低', 'low'] }),
    medium: Object.freeze({ key: 'medium', labelZh: '中', labelEn: 'Medium', aliases: ['中', 'medium'] }),
    high: Object.freeze({ key: 'high', labelZh: '高', labelEn: 'High', aliases: ['高', 'high'] }),
  });

  function normalizeLanguage(value) {
    if (value === 'en' || value === 'zh_CN') return value;
    return DEFAULT_SETTINGS.language;
  }

  function normalizeThinkingLevel(value) {
    if (typeof value !== 'string') return DEFAULT_SETTINGS.geminiThinkingLevel;
    const lowered = value.trim().toLowerCase();
    if (lowered === 'low' || lowered === '低') return 'low';
    if (lowered === 'high' || lowered === '高') return 'high';
    if (lowered === 'medium' || lowered === '中') return 'medium';
    return DEFAULT_SETTINGS.geminiThinkingLevel;
  }

  function normalizeTargetModel(value) {
    if (typeof value !== 'string') return DEFAULT_SETTINGS.targetModel;
    const trimmed = value.trim().replace(/\s+/g, ' ');
    return trimmed || DEFAULT_SETTINGS.targetModel;
  }

  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      geminiEnabled:
        typeof src.geminiEnabled === 'boolean'
          ? src.geminiEnabled
          : DEFAULT_SETTINGS.geminiEnabled,
      googleAiModeEnabled:
        typeof src.googleAiModeEnabled === 'boolean'
          ? src.googleAiModeEnabled
          : DEFAULT_SETTINGS.googleAiModeEnabled,
      targetModel: normalizeTargetModel(src.targetModel),
      geminiThinkingLevel: normalizeThinkingLevel(src.geminiThinkingLevel),
      language: normalizeLanguage(src.language),
    };
  }

  function getChromeStorage(area) {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage[area]) {
      return chrome.storage[area];
    }
    return null;
  }

  function storageGet(area, key) {
    const store = getChromeStorage(area);
    if (!store) return Promise.resolve({});
    return new Promise((resolve) => {
      try {
        store.get(key, (result) => {
          if (chrome.runtime && chrome.runtime.lastError) {
            resolve({});
            return;
          }
          resolve(result || {});
        });
      } catch (_err) {
        resolve({});
      }
    });
  }

  function storageSet(area, payload) {
    const store = getChromeStorage(area);
    if (!store) return Promise.resolve();
    return new Promise((resolve, reject) => {
      try {
        store.set(payload, () => {
          if (chrome.runtime && chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          resolve();
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  async function loadSettings() {
    const result = await storageGet('sync', SETTINGS_STORAGE_KEY);
    return normalizeSettings(result[SETTINGS_STORAGE_KEY]);
  }

  async function saveSettings(partial) {
    const current = await loadSettings();
    const merged = normalizeSettings(Object.assign({}, current, partial));
    await storageSet('sync', { [SETTINGS_STORAGE_KEY]: merged });
    return merged;
  }

  function cleanModelList(models) {
    if (!Array.isArray(models)) return [];
    const seen = new Set();
    const cleaned = [];
    for (const item of models) {
      if (typeof item !== 'string') continue;
      const normalized = item.trim().replace(/\s+/g, ' ');
      if (!normalized || normalized.length > 48) continue;
      const dedupeKey = normalized.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      cleaned.push(normalized);
    }
    return cleaned;
  }

  async function loadScannedModels() {
    const result = await storageGet('local', SCANNED_MODELS_STORAGE_KEY);
    const data = result[SCANNED_MODELS_STORAGE_KEY];
    if (!data || typeof data !== 'object') {
      return {
        gemini: { models: [], updatedAt: 0 },
        googleAiMode: { models: [], updatedAt: 0 },
      };
    }
    return {
      gemini: {
        models: cleanModelList(data.gemini && data.gemini.models),
        updatedAt: Number(data.gemini && data.gemini.updatedAt) || 0,
      },
      googleAiMode: {
        models: cleanModelList(data.googleAiMode && data.googleAiMode.models),
        updatedAt: Number(data.googleAiMode && data.googleAiMode.updatedAt) || 0,
      },
    };
  }

  async function saveScannedModels(siteKey, models) {
    if (siteKey !== 'gemini' && siteKey !== 'googleAiMode') return null;
    const cleaned = cleanModelList(models);
    if (cleaned.length === 0) return null;
    const existing = await loadScannedModels();
    existing[siteKey] = {
      models: cleaned,
      updatedAt: Date.now(),
    };
    await storageSet('local', { [SCANNED_MODELS_STORAGE_KEY]: existing });
    return existing;
  }

  function getMergedScannedModels(scannedData) {
    if (!scannedData || typeof scannedData !== 'object') return [];
    const entries = [
      { site: 'gemini', data: scannedData.gemini },
      { site: 'googleAiMode', data: scannedData.googleAiMode },
    ].sort((a, b) => ((b.data && b.data.updatedAt) || 0) - ((a.data && a.data.updatedAt) || 0));

    const merged = [];
    const seen = new Set();
    for (const entry of entries) {
      const list = cleanModelList(entry.data && entry.data.models);
      for (const name of list) {
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(name);
      }
    }
    return merged;
  }

  function getThinkingLevelMeta(level) {
    const key = normalizeThinkingLevel(level);
    return THINKING_LEVELS[key];
  }

  async function loadRecentLogs() {
    const result = await storageGet('local', RECENT_LOGS_STORAGE_KEY);
    return Array.isArray(result[RECENT_LOGS_STORAGE_KEY]) ? result[RECENT_LOGS_STORAGE_KEY] : [];
  }

  async function appendRecentLog(entry) {
    if (!entry || typeof entry !== 'object') return;
    const logs = await loadRecentLogs();
    logs.unshift(entry);
    if (logs.length > MAX_RECENT_LOGS) {
      logs.length = MAX_RECENT_LOGS;
    }
    await storageSet('local', { [RECENT_LOGS_STORAGE_KEY]: logs }).catch(() => {});
  }

  async function clearRecentLogs() {
    await storageSet('local', { [RECENT_LOGS_STORAGE_KEY]: [] }).catch(() => {});
  }

  const api = {
    SETTINGS_STORAGE_KEY,
    SCANNED_MODELS_STORAGE_KEY,
    RECENT_LOGS_STORAGE_KEY,
    DEFAULT_SETTINGS,
    THINKING_LEVELS,
    normalizeThinkingLevel,
    normalizeTargetModel,
    normalizeSettings,
    loadSettings,
    saveSettings,
    cleanModelList,
    loadScannedModels,
    saveScannedModels,
    getMergedScannedModels,
    getThinkingLevelMeta,
    loadRecentLogs,
    appendRecentLog,
    clearRecentLogs,
  };

  GDM.config = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
