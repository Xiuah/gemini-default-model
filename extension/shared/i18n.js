(function (root) {
  'use strict';

  const GDM = (root.GDM = root.GDM || {});

  const MESSAGES = Object.freeze({
    zh_CN: Object.freeze({
      toastTitle: '默认模型自动切换',
      toastCloseAria: '关闭提示',
      popupTitle: '默认模型自动切换',
      popupSubtitle: 'Gemini 网页版 & Google 搜索 AI 模式',
      statusSynced: '已同步',
      statusSaving: '保存中…',
      statusSaved: '已保存',
      statusSaveFailed: '保存失败',
      statusCopied: '已复制',
      statusCopyFailed: '复制失败',
      sectionSites: '启用站点',
      siteGeminiLabel: 'Gemini 网页版',
      siteGeminiDesc: 'gemini.google.com（仅新发起会话 + 繁忙自动恢复）',
      siteGoogleLabel: 'Google 搜索 AI 模式',
      siteGoogleDesc: 'www.google.com（AI 模式、首页及全部结果页）',
      sectionModel: '目标模型名称',
      btnReset: '恢复默认',
      modelPlaceholder: '例如：Neon（支持任意未来新模型名）',
      scannedTitle: '最近扫描到的可用模型（点击快捷填入）',
      scannedEmpty: '打开 Gemini 或 Google 搜索 AI 模式页面后，扩展将自动记录菜单中可见的模型名称。',
      chipTitle: '点击将目标模型设为 {model}',
      sectionThinking: 'Gemini 思考等级',
      thinkingLow: '低（快速、高效）',
      thinkingMedium: '中（深度适中）',
      thinkingHigh: '高（超级详尽）',
      thinkingHint: '仅作用于 Gemini 网页版；Google 搜索 AI 模式无独立思考等级。',
      logsSummary: '最近运行记录（排障用）',
      btnCopyLogs: '复制日志',
      btnClearLogs: '清空',
      logsEmpty: '暂无运行记录。',
      logTargetPrefix: '目标：{model}',
      logButtonPrefix: '按钮：「{button}」',
      logItemsPrefix: '菜单项({count})：{items}',
      footerHint: '设置自动保存至 Chrome 同步存储，新建会话或切换页面时立即生效。',
      langSwitchTitle: '切换界面语言（中文 / English）',
      levelShort_low: '低',
      levelShort_medium: '中',
      levelShort_high: '高',
      errGeminiMenuNotOpened: '未能打开 Gemini 模型菜单，请检查页面状态。',
      errModelNotFound: '未找到目标模型：{model}',
      errModelLocked: '目标模型不可用或已锁定：{model}',
      errMenuReopenFailed: '已选择模型 {model}，但未能重新打开菜单以设置思考等级：{level}',
      errThinkingUnavailable: '「思考等级」菜单当前不可用（目标：{level}）',
      errThinkingSubmenuNotOpened: '未能展开「思考等级」子菜单（目标：{level}）',
      errThinkingLevelNotFound: '未找到思考等级选项：{level}',
      errThinkingLevelLocked: '思考等级不可用或已锁定：{level}',
      errGooglePlusMenuNotOpened: '未能打开 Google AI 模式的「+」选项菜单。',
    }),
    en: Object.freeze({
      toastTitle: 'Default Model Switcher',
      toastCloseAria: 'Dismiss notification',
      popupTitle: 'Default Model Switcher',
      popupSubtitle: 'Gemini Web & Google Search AI Mode',
      statusSynced: 'Synced',
      statusSaving: 'Saving…',
      statusSaved: 'Saved',
      statusSaveFailed: 'Save failed',
      statusCopied: 'Copied',
      statusCopyFailed: 'Copy failed',
      sectionSites: 'Enabled Sites',
      siteGeminiLabel: 'Gemini Web',
      siteGeminiDesc: 'gemini.google.com (new chats + busy-fallback recovery)',
      siteGoogleLabel: 'Google Search AI Mode',
      siteGoogleDesc: 'www.google.com (AI Mode, homepage & All tab)',
      sectionModel: 'Target Model Name',
      btnReset: 'Reset',
      modelPlaceholder: 'e.g. Neon (any future model name)',
      scannedTitle: 'Recently scanned models (click to fill)',
      scannedEmpty: 'Visit Gemini or Google Search AI Mode to automatically record visible models.',
      chipTitle: 'Click to set target model to {model}',
      sectionThinking: 'Gemini Thinking Level',
      thinkingLow: 'Low (Fast & efficient)',
      thinkingMedium: 'Medium (Balanced depth)',
      thinkingHigh: 'High (Most thorough)',
      thinkingHint: 'Applies to Gemini Web only; Google Search AI Mode has no separate thinking level.',
      logsSummary: 'Recent Activity Logs (Troubleshooting)',
      btnCopyLogs: 'Copy JSON',
      btnClearLogs: 'Clear',
      logsEmpty: 'No recent activity logs yet.',
      logTargetPrefix: 'Target: {model}',
      logButtonPrefix: 'Button: "{button}"',
      logItemsPrefix: 'Items({count}): {items}',
      footerHint: 'Settings sync automatically via Chrome Storage and apply on new sessions.',
      langSwitchTitle: 'Switch UI language (English / 中文)',
      levelShort_low: 'Low',
      levelShort_medium: 'Medium',
      levelShort_high: 'High',
      errGeminiMenuNotOpened: 'Could not open the Gemini model menu. Please check the page state.',
      errModelNotFound: 'Target model not found: {model}',
      errModelLocked: 'Target model is unavailable or locked: {model}',
      errMenuReopenFailed: 'Selected {model}, but failed to reopen menu for thinking level: {level}',
      errThinkingUnavailable: '"Thinking level" menu is currently unavailable (target: {level})',
      errThinkingSubmenuNotOpened: 'Could not expand the "Thinking level" submenu (target: {level})',
      errThinkingLevelNotFound: 'Thinking level option not found: {level}',
      errThinkingLevelLocked: 'Thinking level is unavailable or locked: {level}',
      errGooglePlusMenuNotOpened: 'Could not open the "+" menu in Google Search AI Mode.',
    }),
  });

  function normalizeLanguagePref(pref) {
    if (pref === 'en' || pref === 'zh_CN') return pref;
    return 'auto';
  }

  function detectBrowserLocale() {
    let raw = '';
    if (typeof chrome !== 'undefined' && chrome.i18n && typeof chrome.i18n.getUILanguage === 'function') {
      try {
        raw = chrome.i18n.getUILanguage() || '';
      } catch (_err) {
        raw = '';
      }
    }
    if (!raw && typeof navigator !== 'undefined' && navigator.language) {
      raw = navigator.language;
    }
    return /^zh/i.test(raw) ? 'zh_CN' : 'en';
  }

  function resolveLocale(pref) {
    const normalized = normalizeLanguagePref(pref);
    if (normalized === 'en' || normalized === 'zh_CN') return normalized;
    return detectBrowserLocale();
  }

  function t(key, vars, pref) {
    const locale = resolveLocale(pref);
    const dict = MESSAGES[locale] || MESSAGES.en;
    let template = dict[key];
    if (template === undefined) {
      template = MESSAGES.en[key] !== undefined ? MESSAGES.en[key] : key;
    }
    if (!vars || typeof vars !== 'object') return template;
    return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
    );
  }

  function getThinkingLevelDisplay(levelKey, pref) {
    return t(`levelShort_${levelKey}`, null, pref);
  }

  const api = {
    MESSAGES,
    normalizeLanguagePref,
    detectBrowserLocale,
    resolveLocale,
    t,
    getThinkingLevelDisplay,
  };

  GDM.i18n = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
