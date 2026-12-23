(function (root) {
  'use strict';

  const GDM = (root.GDM = root.GDM || {});

  // 常见图标字体（Material Symbols / Material Icons）文本，解析可见文案时需过滤
  const ICON_LIGATURES = new Set([
    'check',
    'check_circle',
    'done',
    'lock',
    'lock_outline',
    'locked',
    'chevron_right',
    'chevron_left',
    'keyboard_arrow_down',
    'keyboard_arrow_up',
    'keyboard_arrow_right',
    'expand_more',
    'expand_less',
    'arrow_drop_down',
    'arrow_right',
    'add',
    'close',
    'spark',
    'auto_awesome',
    'bolt',
    'star',
    'workspace_premium',
  ]);

  const CHECK_ICON_RE = /^(check|check_circle|done|done_all)$/i;
  const LOCK_ICON_NAME_RE = /^(lock|lock_outline|locked|https)$/i;
  const LOCK_LABEL_RE = /\b(lock|lock_outline|locked)\b|锁定|已锁|不可用/i;

  const STEALTH_CLASS = 'gdm-stealth-switching';
  const STEALTH_STYLE_ID = 'gdm-stealth-style';
  const STEALTH_OVERLAY_SELECTOR =
    '.cdk-overlay-container, .cdk-overlay-pane, .cdk-overlay-backdrop, .mat-mdc-menu-panel, [role="menu"], g-menu, [popover], [data-gdm-stealth="1"]';
  let stealthRefCount = 0;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function sleepCancelable(ms, shouldAbort) {
    if (ms <= 0) return Promise.resolve();
    if (typeof shouldAbort !== 'function') return sleep(ms);
    if (shouldAbort()) return Promise.resolve();

    return new Promise((resolve) => {
      const started = Date.now();
      const step = () => {
        if (shouldAbort() || Date.now() - started >= ms) {
          resolve();
          return;
        }
        const remaining = ms - (Date.now() - started);
        setTimeout(step, Math.min(remaining, 40));
      };
      setTimeout(step, Math.min(ms, 40));
    });
  }

  function isExtensionContextValid() {
    if (typeof chrome === 'undefined') return true;
    try {
      return Boolean(chrome.runtime && chrome.runtime.id);
    } catch (_err) {
      return false;
    }
  }

  function normalizeText(text) {
    if (typeof text !== 'string') return '';
    return text
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function isStealthHiddenOverlay(el) {
    if (!el || !el.matches) return false;
    const ownerDoc = el.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const rootEl = ownerDoc && ownerDoc.documentElement;
    if (!rootEl || !rootEl.classList || !rootEl.classList.contains(STEALTH_CLASS)) {
      return false;
    }
    try {
      return el.matches(STEALTH_OVERLAY_SELECTOR);
    } catch (_err) {
      return false;
    }
  }

  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isConnected === false) return false;
    if (el.hidden === true) return false;
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;

    if (typeof getComputedStyle === 'function') {
      try {
        const style = getComputedStyle(el);
        if (
          style &&
          (style.display === 'none' ||
            style.visibility === 'hidden' ||
            style.visibility === 'collapse' ||
            (parseFloat(style.opacity) === 0 && !isStealthHiddenOverlay(el)))
        ) {
          return false;
        }
      } catch (_err) {
        // 忽略离线或测试环境中 getComputedStyle 抛错
      }
    }

    if (typeof el.getBoundingClientRect === 'function') {
      const rect = el.getBoundingClientRect();
      if (rect && (rect.width <= 0 || rect.height <= 0)) {
        return false;
      }
    }

    return true;
  }

  async function withStealthMenus(doc, fn) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    const rootEl = d && d.documentElement;
    let styleEl = null;

    stealthRefCount += 1;
    if (rootEl && typeof d.createElement === 'function') {
      styleEl = typeof d.getElementById === 'function' ? d.getElementById(STEALTH_STYLE_ID) : null;
      if (!styleEl) {
        styleEl = d.createElement('style');
        styleEl.id = STEALTH_STYLE_ID;
        styleEl.textContent = `
          html.${STEALTH_CLASS} .cdk-overlay-container,
          html.${STEALTH_CLASS} .cdk-overlay-pane,
          html.${STEALTH_CLASS} .cdk-overlay-backdrop,
          html.${STEALTH_CLASS} .mat-mdc-menu-panel,
          html.${STEALTH_CLASS} [role="menu"],
          html.${STEALTH_CLASS} g-menu,
          html.${STEALTH_CLASS} [popover],
          html.${STEALTH_CLASS} [data-gdm-stealth="1"] {
            opacity: 0 !important;
            transition: none !important;
            animation: none !important;
            transition-duration: 0ms !important;
            animation-duration: 0ms !important;
          }
          html.${STEALTH_CLASS} .cdk-overlay-container *,
          html.${STEALTH_CLASS} [role="menu"] *,
          html.${STEALTH_CLASS} g-menu *,
          html.${STEALTH_CLASS} [data-gdm-stealth="1"] * {
            transition-duration: 0ms !important;
            animation-duration: 0ms !important;
          }
        `;
        const parent = d.head || rootEl;
        if (parent && typeof parent.appendChild === 'function') {
          parent.appendChild(styleEl);
        }
      }
      if (rootEl.classList && typeof rootEl.classList.add === 'function') {
        rootEl.classList.add(STEALTH_CLASS);
      }
    }

    try {
      return await fn();
    } finally {
      stealthRefCount = Math.max(0, stealthRefCount - 1);
      if (stealthRefCount === 0 && rootEl) {
        if (rootEl.classList && typeof rootEl.classList.remove === 'function') {
          rootEl.classList.remove(STEALTH_CLASS);
        }
        if (styleEl && typeof styleEl.remove === 'function') {
          styleEl.remove();
        } else if (styleEl && styleEl.parentNode && typeof styleEl.parentNode.removeChild === 'function') {
          styleEl.parentNode.removeChild(styleEl);
        }
      }
    }
  }

  function isIconElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'mat-icon' || tag === 'svg') return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    if (/\b(material-icons|material-symbols|google-symbols|mat-icon)\b/i.test(cls)) {
      return true;
    }
    return false;
  }

  function getTextLines(el) {
    if (!el) return [];
    const raw =
      typeof el.innerText === 'string' && el.innerText.length > 0
        ? el.innerText
        : el.textContent || '';

    const rawLines = raw.split(/\r?\n/);
    const result = [];
    for (const line of rawLines) {
      const cleaned = normalizeText(line).replace(/^[✓✔•·\s]+|[✓✔▾▴▸^⌄⌃\s]+$/g, '').trim();
      if (!cleaned) continue;
      if (ICON_LIGATURES.has(cleaned.toLowerCase())) continue;
      result.push(cleaned);
    }
    return result;
  }

  function getCleanText(el) {
    return getTextLines(el).join(' ');
  }

  function scoreModelMatch(elOrText, targetModel) {
    const target = normalizeText(targetModel);
    if (!target) return 0;

    const lines =
      typeof elOrText === 'string'
        ? elOrText
            .split(/\r?\n/)
            .map((line) => normalizeText(line))
            .filter(Boolean)
        : getTextLines(elOrText);

    if (lines.length === 0) return 0;

    const fullText = lines.join(' ');
    const targetLower = target.toLowerCase();
    const fullLower = fullText.toLowerCase();

    if (fullLower === targetLower) return 3;

    for (const line of lines) {
      if (line.toLowerCase() === targetLower) return 2;
    }

    // 使用非字母数字边界避免 "Neon" 误匹配 "Neonatal"
    const boundaryRe = new RegExp(
      `(?:^|[^a-z0-9])${escapeRegExp(target)}(?:$|[^a-z0-9])`,
      'i'
    );
    for (const line of lines) {
      if (boundaryRe.test(line)) return 1;
    }

    // 针对纯中文等非 ASCII 目标词做兜底匹配
    if (/[^\x00-\x7F]/.test(target) && fullLower.includes(targetLower)) {
      return 1;
    }

    return 0;
  }

  function scoreLabelMatch(elOrText, aliases) {
    if (!Array.isArray(aliases) || aliases.length === 0) return 0;
    const lines =
      typeof elOrText === 'string'
        ? elOrText
            .split(/\r?\n/)
            .map((line) => normalizeText(line))
            .filter(Boolean)
        : getTextLines(elOrText);

    if (lines.length === 0) return 0;
    const primaryLine = lines[0].toLowerCase();

    for (const alias of aliases) {
      const a = normalizeText(alias).toLowerCase();
      if (!a) continue;
      if (primaryLine === a) return 3;
      const boundaryRe = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(a)}(?:$|[^a-z0-9])`, 'i');
      if (boundaryRe.test(lines[0])) return 2;
    }

    // 次级行兜底仅限完整行精确匹配，防止“中”误匹配副标题“深度适中”
    for (let i = 1; i < lines.length; i++) {
      const lineLower = lines[i].toLowerCase();
      for (const alias of aliases) {
        if (lineLower === normalizeText(alias).toLowerCase()) return 1;
      }
    }

    return 0;
  }

  function isElementDisabledOrLocked(el) {
    if (!el) return true;
    if (el.disabled === true) return true;
    if (el.hasAttribute && el.hasAttribute('disabled')) return true;
    if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return true;

    const cls = typeof el.className === 'string' ? el.className : '';
    if (/\b(disabled|is-disabled|mat-mdc-menu-item-disabled|locked)\b/i.test(cls)) {
      return true;
    }

    const ownLabel = normalizeText(
      (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))) || ''
    );
    if (/\b(locked|unavailable)\b|已锁定|不可用|升级解锁/i.test(ownLabel)) {
      return true;
    }

    if (typeof el.querySelectorAll === 'function') {
      const iconCandidates = el.querySelectorAll(
        'mat-icon, svg, [data-mat-icon-name], [fonticon], [aria-label], .material-icons, .material-symbols, .google-symbols'
      );
      for (const icon of iconCandidates) {
        if (!isVisible(icon)) continue;
        const iconAttrName = normalizeText(
          (icon.getAttribute &&
            (icon.getAttribute('data-mat-icon-name') ||
              icon.getAttribute('fonticon') ||
              icon.getAttribute('data-icon'))) ||
            ''
        );
        const iconAria = normalizeText((icon.getAttribute && icon.getAttribute('aria-label')) || '');
        const iconText = isIconElement(icon) ? normalizeText(icon.textContent || '') : '';
        if (
          LOCK_ICON_NAME_RE.test(iconAttrName) ||
          LOCK_ICON_NAME_RE.test(iconText) ||
          LOCK_LABEL_RE.test(iconAria)
        ) {
          return true;
        }
      }
    }

    return false;
  }

  function isElementSelected(el) {
    if (!el || !el.getAttribute) return false;
    if (el.getAttribute('aria-checked') === 'true') return true;
    if (el.getAttribute('aria-selected') === 'true') return true;
    if (el.getAttribute('aria-current') === 'true') return true;
    if (el.getAttribute('data-selected') === 'true') return true;

    const cls = typeof el.className === 'string' ? el.className : '';
    if (/(?:^|\s)(selected|is-selected|mdc-list-item--selected)(?:\s|$)/i.test(cls)) {
      return true;
    }

    const rawText = el.textContent || '';
    if (/[✓✔]/.test(rawText)) {
      return true;
    }

    if (typeof el.querySelectorAll === 'function') {
      const icons = el.querySelectorAll(
        'mat-icon, svg, [data-mat-icon-name], [fonticon], [aria-label], .material-icons, .material-symbols, .google-symbols'
      );
      for (const icon of icons) {
        if (!isVisible(icon)) continue;
        const attr = normalizeText(
          (icon.getAttribute &&
            (icon.getAttribute('data-mat-icon-name') ||
              icon.getAttribute('fonticon') ||
              icon.getAttribute('aria-label') ||
              icon.getAttribute('data-icon'))) ||
            ''
        );
        const text = isIconElement(icon) ? normalizeText(icon.textContent || '') : '';
        if (
          CHECK_ICON_RE.test(attr) ||
          CHECK_ICON_RE.test(text) ||
          /已选|已选中|当前选中|selected/i.test(attr)
        ) {
          return true;
        }
      }
    }

    return false;
  }

  function dispatchEventSafe(el, EventCtor, type, init) {
    if (!el || typeof el.dispatchEvent !== 'function' || typeof EventCtor !== 'function') {
      return;
    }
    try {
      el.dispatchEvent(new EventCtor(type, init));
    } catch (_err) {
      // 忽略部分环境中 PointerEvent 构造不支持的情况
    }
  }

  function safeClick(el) {
    if (!el) return false;
    const baseInit = { bubbles: true, cancelable: true, view: typeof window !== 'undefined' ? window : undefined };
    if (typeof PointerEvent === 'function') {
      dispatchEventSafe(el, PointerEvent, 'pointerdown', Object.assign({ pointerId: 1, isPrimary: true }, baseInit));
    }
    if (typeof MouseEvent === 'function') {
      dispatchEventSafe(el, MouseEvent, 'mousedown', baseInit);
    }
    if (typeof PointerEvent === 'function') {
      dispatchEventSafe(el, PointerEvent, 'pointerup', Object.assign({ pointerId: 1, isPrimary: true }, baseInit));
    }
    if (typeof MouseEvent === 'function') {
      dispatchEventSafe(el, MouseEvent, 'mouseup', baseInit);
    }
    if (typeof el.click === 'function') {
      el.click();
    } else if (typeof MouseEvent === 'function') {
      dispatchEventSafe(el, MouseEvent, 'click', baseInit);
    }
    return true;
  }

  function triggerHover(el) {
    if (!el) return;
    const baseInit = { bubbles: true, cancelable: true, view: typeof window !== 'undefined' ? window : undefined };
    if (typeof PointerEvent === 'function') {
      dispatchEventSafe(el, PointerEvent, 'pointerover', baseInit);
      dispatchEventSafe(el, PointerEvent, 'pointerenter', Object.assign({}, baseInit, { bubbles: false }));
    }
    if (typeof MouseEvent === 'function') {
      dispatchEventSafe(el, MouseEvent, 'mouseover', baseInit);
      dispatchEventSafe(el, MouseEvent, 'mouseenter', Object.assign({}, baseInit, { bubbles: false }));
    }
  }

  function pressEscape(target) {
    const el =
      target ||
      (typeof document !== 'undefined' && (document.activeElement || document.body)) ||
      null;
    if (!el || typeof KeyboardEvent !== 'function') return;
    const init = {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
      which: 27,
      bubbles: true,
      cancelable: true,
    };
    dispatchEventSafe(el, KeyboardEvent, 'keydown', init);
    dispatchEventSafe(el, KeyboardEvent, 'keyup', init);
  }

  function restoreFocus(inputEl) {
    if (!inputEl || !isVisible(inputEl) || typeof inputEl.focus !== 'function') return;
    try {
      inputEl.focus({ preventScroll: true });
    } catch (_err) {
      try {
        inputEl.focus();
      } catch (_err2) {
        // 忽略聚焦失败
      }
    }
  }

  function waitFor(fn, options) {
    const opts = options || {};
    // timeoutMs <= 0 或 Infinity 表示纯事件驱动等待，直至目标控件真正加载就绪或被取消，不触发超时误报
    const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 2500;
    const hasTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0;
    const intervalMs = typeof opts.intervalMs === 'number' ? opts.intervalMs : hasTimeout ? 80 : 400;
    const shouldAbort = typeof opts.shouldAbort === 'function' ? opts.shouldAbort : null;
    const observeRoot =
      opts.observeRoot || (typeof document !== 'undefined' ? document.body || document.documentElement : null);

    if (shouldAbort && shouldAbort()) return Promise.resolve(null);

    try {
      const immediate = fn();
      if (immediate) return Promise.resolve(immediate);
    } catch (_err) {
      // 继续等待
    }

    return new Promise((resolve) => {
      let settled = false;
      let observer = null;
      let pollTimer = null;
      let timeoutTimer = null;
      let throttleTimer = null;

      function finish(value) {
        if (settled) return;
        settled = true;
        if (observer) observer.disconnect();
        if (pollTimer) clearInterval(pollTimer);
        if (timeoutTimer) clearTimeout(timeoutTimer);
        if (throttleTimer) clearTimeout(throttleTimer);
        resolve(value);
      }

      function check() {
        if (settled) return;
        if (shouldAbort && shouldAbort()) {
          finish(null);
          return;
        }
        try {
          const result = fn();
          if (result) finish(result);
        } catch (_err) {
          // 忽略检查过程中的瞬时 DOM 变更异常
        }
      }

      function scheduleCheck() {
        if (settled || throttleTimer) return;
        // 对高频 DOM 变更做 32ms 节流，防止切换长对话时密集同步重排导致页面卡顿
        throttleTimer = setTimeout(() => {
          throttleTimer = null;
          check();
        }, 32);
      }

      if (observeRoot && typeof MutationObserver === 'function') {
        observer = new MutationObserver(scheduleCheck);
        observer.observe(observeRoot, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'style', 'aria-expanded', 'aria-hidden', 'hidden', 'disabled', 'aria-disabled'],
        });
      }

      pollTimer = setInterval(check, Math.max(intervalMs, 40));
      if (hasTimeout) {
        timeoutTimer = setTimeout(() => finish(null), timeoutMs);
      }
    });
  }

  function snapshotVisibleElements(selector, doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    const set = new Set();
    if (!d || typeof d.querySelectorAll !== 'function') return set;
    for (const el of d.querySelectorAll(selector)) {
      if (isVisible(el)) set.add(el);
    }
    return set;
  }

  function findNewVisibleElement(beforeSet, selector, predicate, doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || typeof d.querySelectorAll !== 'function') return null;
    const candidates = Array.from(d.querySelectorAll(selector));
    // 倒序遍历：后挂载的弹层通常在 DOM 末尾（例如 Angular CDK overlay）
    for (let i = candidates.length - 1; i >= 0; i--) {
      const el = candidates[i];
      if (beforeSet && beforeSet.has(el)) continue;
      if (!isVisible(el)) continue;
      if (typeof predicate === 'function' && !predicate(el)) continue;
      return el;
    }
    return null;
  }

  function serializePayload(payload) {
    try {
      return JSON.stringify(payload);
    } catch (_err) {
      return String(payload);
    }
  }

  function log(level, site, event, details) {
    const prefix = `[GDM][${site}] ${event}`;
    const payload = Object.assign(
      {
        level,
        site,
        event,
        url: typeof location !== 'undefined' ? location.href : '',
        timestamp: new Date().toISOString(),
      },
      details || {}
    );

    // 序列化为纯文本字符串输出，彻底消除 DevTools Save as 的 "Object" 与扩展错误页的 "[object Object]"
    const consoleMethod = level === 'error' ? 'warn' : level;
    const logger =
      typeof console !== 'undefined' && typeof console[consoleMethod] === 'function'
        ? console[consoleMethod].bind(console)
        : console.log.bind(console);
    logger(`${prefix} ${serializePayload(payload)}`);

    // 将完整诊断字段写入 chrome.storage.local，便于通过 Popup 一键复制全量排障 JSON
    if (
      GDM.config &&
      typeof GDM.config.appendRecentLog === 'function' &&
      isExtensionContextValid() &&
      (level === 'warn' ||
        level === 'error' ||
        event === 'switched' ||
        event === 'already_matched' ||
        event === 'post_hydration_retry' ||
        event === 'busy_fallback_detected' ||
        event === 'busy_fallback_restored')
    ) {
      const record = {
        time: payload.timestamp,
        level,
        site,
        event,
        url: payload.url,
        message: (details && (details.toastMessage || details.message)) || '',
      };
      const diagnosticKeys = [
        'targetModel',
        'thinkingLevel',
        'modelChanged',
        'thinkingChanged',
        'buttonText',
        'buttonAria',
        'buttonTag',
        'buttonTestId',
        'itemText',
        'scannedModels',
        'visibleItems',
        'submenuItems',
        'openPanelsCount',
      ];
      if (details && typeof details === 'object') {
        for (const k of diagnosticKeys) {
          if (details[k] !== undefined) {
            record[k] = details[k];
          }
        }
      }
      GDM.config.appendRecentLog(record).catch(() => {});
    }
  }

  const api = {
    ICON_LIGATURES,
    sleep,
    sleepCancelable,
    isExtensionContextValid,
    normalizeText,
    escapeRegExp,
    isVisible,
    isIconElement,
    getTextLines,
    getCleanText,
    scoreModelMatch,
    scoreLabelMatch,
    isElementDisabledOrLocked,
    isElementSelected,
    safeClick,
    triggerHover,
    pressEscape,
    restoreFocus,
    withStealthMenus,
    waitFor,
    snapshotVisibleElements,
    findNewVisibleElement,
    log,
  };

  GDM.dom = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
