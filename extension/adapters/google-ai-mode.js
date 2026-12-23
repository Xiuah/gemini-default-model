(function (root) {
  'use strict';

  const GDM = (root.GDM = root.GDM || {});

  const SITE_KEY = 'googleAiMode';
  const MENU_OVERLAY_SELECTOR =
    '[role="menu"], [role="listbox"], [role="dialog"], g-menu, [popover]';
  const MENU_ITEM_SELECTOR =
    '[role="menuitemradio"], [role="menuitem"], [role="option"], g-menu-item';

  const AI_MODE_TAB_RE = /^AI\s*(?:模式|Mode)$/i;
  const PLUS_LABEL_RE =
    /添加|更多|上传|附件|工具|模型|菜单|选项|输入|功能|add|more|attach|upload|menu|plus|options|tools/i;
  const EXCLUDE_PLUS_RE =
    /发送|提交|搜索|麦克风|语音|清除|关闭|历史|新建|相机|镜头|AI\s*模式|AI\s*Mode|send|submit|search|mic|voice|clear|close|history|new\s*chat|lens|camera/i;

  // 附件区与工具区固定项过滤，用于从 `+` 菜单中精准识别模型区选项
  const NON_MODEL_ITEM_RE =
    /^(添加图片|添加照片|添加文件|上传图片|上传文件|从云端硬盘添加|从\s*Google\s*云端硬盘添加|生成图片|图片生成|创建图片|Canvas|深度搜索|深度研究|Deep\s*Search|Deep\s*Research|Add\s*images?|Add\s*photos?|Add\s*files?|Upload\s*images?|Upload\s*files?|Add\s*from\s*(?:Google\s*)?Drive|Google\s*Drive|Create\s*images?|Generate\s*images?)$/i;

  const KNOWN_MENU_SIGNAL_RE =
    /添加图片|添加文件|从云端硬盘添加|生成图片|Canvas|Hydrogen|Helium|Neon|Carbon|Add\s*image|Add\s*file|Create\s*image/i;

  function getDeps() {
    return {
      config: GDM.config,
      dom: GDM.dom,
      toast: GDM.toast,
      i18n: GDM.i18n,
    };
  }

  function msg(i18n, key, vars, lang) {
    return i18n && typeof i18n.t === 'function' ? i18n.t(key, vars, lang) : key;
  }

  function isTargetHost(loc) {
    const l = loc || (typeof location !== 'undefined' ? location : null);
    return Boolean(l && l.hostname === 'www.google.com');
  }

  function isGoogleHomepage(loc) {
    const l = loc || (typeof location !== 'undefined' ? location : null);
    if (!isTargetHost(l)) return false;
    const path = (l.pathname || '/').replace(/\/+$/, '') || '/';
    return path === '/' || path === '/webhp';
  }

  function isGoogleSearchResultsPage(loc) {
    const l = loc || (typeof location !== 'undefined' ? location : null);
    if (!isTargetHost(l)) return false;
    const path = (l.pathname || '/').replace(/\/+$/, '') || '/';
    return path === '/search';
  }

  function isExplicitAiMode(loc, doc) {
    const { dom } = getDeps();
    const l = loc || (typeof location !== 'undefined' ? location : null);
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!isTargetHost(l)) return false;

    try {
      const params = new URLSearchParams(l.search || '');
      if (params.get('udm') === '50') return true;
      if (/^\/aimode(\/|$)/i.test(l.pathname || '')) return true;
    } catch (_err) {
      // 忽略异常 URL 解析
    }

    if (d && typeof d.querySelectorAll === 'function') {
      const activeTabs = d.querySelectorAll(
        '[role="tab"][aria-selected="true"], a[aria-current="page"], [aria-current="page"]'
      );
      for (const tab of activeTabs) {
        if (!dom.isVisible(tab)) continue;
        if (AI_MODE_TAB_RE.test(dom.getCleanText(tab))) {
          return true;
        }
      }
    }

    return false;
  }

  function isActivePage(loc, doc) {
    // 覆盖显式 AI 模式页面、Google 首页，以及搜索结果「全部」页（聚焦搜索栏后动态呈现 `+` 菜单）
    return isExplicitAiMode(loc, doc) || isGoogleHomepage(loc) || isGoogleSearchResultsPage(loc);
  }

  function scorePlusButton(btn, inputEl, dom) {
    if (!dom.isVisible(btn)) return -1;
    const aria = dom.normalizeText((btn.getAttribute && btn.getAttribute('aria-label')) || '');
    const title = dom.normalizeText((btn.getAttribute && btn.getAttribute('title')) || '');
    const text = dom.getCleanText(btn);
    const rawText = dom.normalizeText(btn.textContent || '');
    const combined = `${aria} ${title} ${text}`.trim();

    if (EXCLUDE_PLUS_RE.test(aria) || EXCLUDE_PLUS_RE.test(title)) return -1;
    if (!aria && text && EXCLUDE_PLUS_RE.test(text)) return -1;
    // `+` 按钮通常是纯图标圆形按钮，不含长段文案
    if (text.length > 16) return -1;

    let score = 0;

    if (PLUS_LABEL_RE.test(aria) || PLUS_LABEL_RE.test(title)) {
      score += 45;
    }

    const hasPopup = btn.getAttribute && btn.getAttribute('aria-haspopup');
    const hasExpanded = btn.hasAttribute && btn.hasAttribute('aria-expanded');
    if (hasPopup === 'menu' || hasPopup === 'listbox' || hasPopup === 'true' || hasExpanded) {
      score += 35;
    }

    if (text === '+' || /^add$/i.test(rawText)) {
      score += 35;
    } else if (
      btn.querySelector &&
      btn.querySelector('svg, mat-icon, .google-symbols, .material-symbols-outlined')
    ) {
      score += 10;
    }

    if (
      typeof btn.getBoundingClientRect === 'function' &&
      inputEl &&
      typeof inputEl.getBoundingClientRect === 'function'
    ) {
      const br = btn.getBoundingClientRect();
      const ir = inputEl.getBoundingClientRect();
      if (br.width > 0 && br.height > 0 && ir.width > 0 && ir.height > 0) {
        const isCircular = Math.abs(br.width - br.height) <= 12 && br.width <= 56;
        const nearLeftSide = br.left <= ir.left + Math.max(140, ir.width * 0.4);
        const nearBottomOrInside = br.top >= ir.top - 24 && br.top <= ir.bottom + 80;
        if (isCircular && nearLeftSide && nearBottomOrInside) {
          score += 25;
          // Google 首页搜索栏中 `+` 按钮位于输入框左侧边缘
          if (br.left <= ir.left + 32) {
            score += 15;
          }
        }
      }
    }

    return score;
  }

  function findComposerAndPlusButton(doc) {
    const { dom } = getDeps();
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return null;

    const inputs = Array.from(
      d.querySelectorAll(
        'textarea, input[name="q"], input[role="combobox"], [role="textbox"][contenteditable="true"], [contenteditable="true"]'
      )
    ).filter((el) => dom.isVisible(el));

    let bestPair = null;
    let bestScore = 0;

    for (const inputEl of inputs) {
      let container = inputEl.parentElement;
      for (let depth = 0; depth < 6 && container && container !== d.body; depth++) {
        const buttons = Array.from(container.querySelectorAll('button, [role="button"]')).filter((b) =>
          dom.isVisible(b)
        );
        for (const btn of buttons) {
          const s = scorePlusButton(btn, inputEl, dom);
          if (s > bestScore) {
            bestScore = s;
            bestPair = { composerInput: inputEl, plusButton: btn };
          }
        }
        if (bestPair && bestScore >= 45) {
          return bestPair;
        }
        container = container.parentElement;
      }
    }

    return bestScore >= 35 ? bestPair : null;
  }

  function getMenuItems(menuEl, dom) {
    if (!menuEl || typeof menuEl.querySelectorAll !== 'function') return [];
    let raw = Array.from(menuEl.querySelectorAll(MENU_ITEM_SELECTOR)).filter((el) => dom.isVisible(el));
    if (raw.length === 0) {
      raw = Array.from(menuEl.querySelectorAll('button, [role="button"], a[href], [tabindex="0"]')).filter(
        (el) => dom.isVisible(el) && dom.getCleanText(el).length > 0
      );
    }
    if (raw.length < 2) {
      // 兼容 Google 搜索 Wiz 组件中仅带 jsaction + tabindex="-1" 的菜单行
      const wizRows = Array.from(menuEl.querySelectorAll('[jsaction][tabindex]')).filter(
        (el) => dom.isVisible(el) && dom.getCleanText(el).length > 0 && dom.getCleanText(el).length <= 60
      );
      if (wizRows.length >= 2) {
        raw = wizRows;
      }
    }
    return raw.filter((el) => !raw.some((other) => other !== el && other.contains(el)));
  }

  function getVisibleMenuCandidates(doc, dom) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return [];
    return Array.from(d.querySelectorAll(MENU_OVERLAY_SELECTOR)).filter(
      (el) => dom.isVisible(el) && getMenuItems(el, dom).length >= 2
    );
  }

  function findFallbackFloatingMenu(doc, beforeFloatingSet, targetModel, dom) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || typeof d.querySelectorAll !== 'function') return null;

    const containers = Array.from(d.querySelectorAll('div, ul, section'));
    for (let i = containers.length - 1; i >= 0; i--) {
      const el = containers[i];
      if (beforeFloatingSet && beforeFloatingSet.has(el)) continue;
      if (!dom.isVisible(el)) continue;

      const text = dom.getCleanText(el);
      if (!text || text.length > 600) continue;
      if (!KNOWN_MENU_SIGNAL_RE.test(text) && dom.scoreModelMatch(text, targetModel) === 0) {
        continue;
      }

      const items = getMenuItems(el, dom);
      if (items.length >= 2 && items.length <= 20) {
        // 尽量返回最内层包含所有菜单项的容器
        return el;
      }
    }
    return null;
  }

  function extractModelItems(menuEl, dom) {
    const allItems = getMenuItems(menuEl, dom);
    if (allItems.length === 0) return { allItems: [], modelItems: [] };

    // 策略 1：Google AI 模式模型项若使用 role="menuitemradio"，直接精准区分
    const radioItems = allItems.filter(
      (el) => el.getAttribute && el.getAttribute('role') === 'menuitemradio'
    );
    if (radioItems.length > 0) {
      return {
        allItems,
        modelItems: radioItems.filter((el) => !NON_MODEL_ITEM_RE.test(dom.getCleanText(el))),
      };
    }

    // 策略 2：若存在分组容器（[role="group"]），优先挑选不含附件/工具关键词的最后一组
    if (typeof menuEl.querySelectorAll === 'function') {
      const groups = Array.from(menuEl.querySelectorAll('[role="group"]')).filter((g) => dom.isVisible(g));
      if (groups.length >= 2) {
        for (let i = groups.length - 1; i >= 0; i--) {
          const groupItems = getMenuItems(groups[i], dom);
          const filtered = groupItems.filter((el) => !NON_MODEL_ITEM_RE.test(dom.getCleanText(el)));
          if (filtered.length > 0 && filtered.length === groupItems.length) {
            return { allItems, modelItems: filtered };
          }
        }
      }
    }

    // 策略 3：过滤已知附件区与工具区文案，剩余项视为模型区候选项
    const filtered = allItems.filter((el) => {
      const lines = dom.getTextLines(el);
      const primary = lines[0] || dom.getCleanText(el);
      return primary && !NON_MODEL_ITEM_RE.test(primary);
    });

    return { allItems, modelItems: filtered };
  }

  function extractCleanModelNames(modelItems, dom) {
    const names = [];
    for (const item of modelItems) {
      const lines = dom.getTextLines(item);
      const primary = lines[0] || dom.getCleanText(item);
      if (primary && !NON_MODEL_ITEM_RE.test(primary)) {
        names.push(primary);
      }
    }
    return names;
  }

  function isPlusMenuAlreadyOpen(doc, dom) {
    const candidates = getVisibleMenuCandidates(doc, dom);
    for (const el of candidates) {
      // 排除 Google 搜索框聚焦时自动弹出的搜索联想词列表（role="listbox"），仅检测模型/附件 `+` 菜单
      const text = dom.getCleanText(el);
      if (KNOWN_MENU_SIGNAL_RE.test(text)) {
        return true;
      }
    }
    return false;
  }

  function isQuickHidden(el) {
    if (!el) return true;
    if (el.hidden === true) return true;
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return true;
    if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return true;
    // 兼容 Google 搜索使用混淆 CSS 类（如 display:none）预先挂载隐藏菜单的情况
    if (typeof el.offsetWidth === 'number' && typeof el.offsetHeight === 'number') {
      if (el.offsetWidth === 0 || el.offsetHeight === 0) return true;
    } else if (typeof el.getBoundingClientRect === 'function') {
      const rect = el.getBoundingClientRect();
      if (rect && (rect.width <= 0 || rect.height <= 0)) return true;
    }
    return false;
  }

  async function openPlusMenu(plusButton, targetModel, doc, dom, isCancelled) {
    const beforeMenus = new Set(getVisibleMenuCandidates(doc, dom));
    const beforeVisibleContainers = new Set(
      doc && typeof doc.querySelectorAll === 'function'
        ? Array.from(doc.querySelectorAll('div, ul, section')).filter((el) => !isQuickHidden(el))
        : []
    );

    dom.safeClick(plusButton);

    return dom.waitFor(
      () => {
        const controlsId =
          plusButton.getAttribute &&
          (plusButton.getAttribute('aria-controls') || plusButton.getAttribute('aria-owns'));
        if (controlsId && doc && typeof doc.getElementById === 'function') {
          const controlled = doc.getElementById(controlsId);
          if (controlled && dom.isVisible(controlled) && getMenuItems(controlled, dom).length >= 2) {
            return controlled;
          }
        }

        const currentMenus = getVisibleMenuCandidates(doc, dom);
        for (let i = currentMenus.length - 1; i >= 0; i--) {
          if (!beforeMenus.has(currentMenus[i])) return currentMenus[i];
        }

        return findFallbackFloatingMenu(doc, beforeVisibleContainers, targetModel, dom);
      },
      {
        timeoutMs: 1800,
        intervalMs: 40,
        observeRoot: doc && doc.body,
        shouldAbort: isCancelled,
      }
    );
  }

  async function closePlusMenu(menuEl, plusButton, doc, dom) {
    if (!menuEl || !dom.isVisible(menuEl)) return;

    dom.pressEscape(menuEl);
    await dom.sleep(70);
    if (!dom.isVisible(menuEl)) return;

    if (plusButton && dom.isVisible(plusButton)) {
      dom.safeClick(plusButton);
      await dom.sleep(70);
    }

    if (dom.isVisible(menuEl) && doc && doc.body) {
      dom.pressEscape(doc.body);
      await dom.sleep(50);
    }
  }

  function findBestMatchingItem(items, targetModel, dom) {
    let bestItem = null;
    let bestScore = 0;
    for (const item of items) {
      const s = dom.scoreModelMatch(item, targetModel);
      if (s > bestScore) {
        bestScore = s;
        bestItem = item;
      }
    }
    return bestItem;
  }

  function isPlusButtonReady(btn, dom) {
    if (!btn || !dom.isVisible(btn)) return false;
    if (btn.disabled === true) return false;
    if (btn.hasAttribute && btn.hasAttribute('disabled')) return false;
    if (btn.getAttribute && btn.getAttribute('aria-disabled') === 'true') return false;
    return true;
  }

  function describeButtonMeta(btn, dom) {
    if (!btn) return {};
    return {
      buttonText: dom.getCleanText(btn),
      buttonAria: dom.normalizeText((btn.getAttribute && btn.getAttribute('aria-label')) || ''),
      buttonTag: (btn.tagName || '').toLowerCase(),
    };
  }

  async function apply(settings, options) {
    const { config, dom, toast, i18n } = getDeps();
    const opts = options || {};
    const doc = opts.doc || (typeof document !== 'undefined' ? document : null);
    const loc = opts.loc || (typeof location !== 'undefined' ? location : null);
    const language = settings.language || 'auto';
    // 显式 AI 模式默认 0 = 事件驱动就绪等待，直至 `+` 按钮真正加载并可交互，绝不提前超时报错
    const hasExplicitTimeout = typeof opts.waitTimeoutMs === 'number';
    const waitTimeoutMs = hasExplicitTimeout ? opts.waitTimeoutMs : 0;

    if (!settings.googleAiModeEnabled) {
      return { status: 'disabled' };
    }

    if (!isActivePage(loc, doc)) {
      return { status: 'skipped', reason: 'not_ai_mode' };
    }

    const targetModel = config.normalizeTargetModel(settings.targetModel);
    const isCancelled = typeof opts.isCancelled === 'function' ? opts.isCancelled : () => false;
    const explicitAiMode = isExplicitAiMode(loc, doc);
    const optionalPlusPage = !explicitAiMode && (isGoogleHomepage(loc) || isGoogleSearchResultsPage(loc));
    const searchResultsTab = !explicitAiMode && isGoogleSearchResultsPage(loc);

    // 若用户此时已手动打开了 `+` 菜单，不打断用户操作（不误拦搜索联想下拉框）
    if (isPlusMenuAlreadyOpen(doc, dom)) {
      dom.log('info', SITE_KEY, 'skip_menu_already_open', {});
      return { status: 'skipped', reason: 'menu_already_open' };
    }

    // 「全部」页与首页在 `+` 尚未显现时快速让出等待聚焦/后续变更；显式 AI 模式纯事件驱动等待 `+` 就绪
    const effectiveWaitMs = searchResultsTab
      ? hasExplicitTimeout
        ? Math.min(waitTimeoutMs, 200)
        : 200
      : optionalPlusPage
        ? hasExplicitTimeout
          ? Math.min(waitTimeoutMs, 2500)
          : 2500
        : waitTimeoutMs;

    const pair = await dom.waitFor(
      () => {
        const found = findComposerAndPlusButton(doc);
        return found && isPlusButtonReady(found.plusButton, dom) ? found : null;
      },
      {
        timeoutMs: effectiveWaitMs,
        intervalMs: effectiveWaitMs > 0 ? 100 : 350,
        observeRoot: doc && doc.body,
        shouldAbort: isCancelled,
      }
    );

    if (isCancelled()) {
      return { status: 'cancelled' };
    }

    if (!pair) {
      if (optionalPlusPage) {
        dom.log('info', SITE_KEY, 'skip_plus_not_visible_yet', { searchResultsTab });
        return { status: 'skipped', reason: 'plus_button_not_visible_yet' };
      }
      dom.log('info', SITE_KEY, 'skip_not_ready', { targetModel });
      return { status: 'skipped', reason: 'not_ready' };
    }

    let { composerInput, plusButton } = pair;

    // 在无感隐身模式下执行 `+` 菜单打开、模型扫描、选择与关闭
    return dom.withStealthMenus(doc, async () => {
      if (isCancelled()) return { status: 'cancelled' };
      let menuEl = await openPlusMenu(plusButton, targetModel, doc, dom, isCancelled);
      // 标签页来回切换瞬间 Google 事件处理器可能尚未绑定完成，短等后重查节点重试一次
      if (!menuEl && !isCancelled()) {
        await dom.sleepCancelable(240, isCancelled);
        if (!isCancelled()) {
          const refreshedPair = findComposerAndPlusButton(doc);
          if (refreshedPair && isPlusButtonReady(refreshedPair.plusButton, dom)) {
            composerInput = refreshedPair.composerInput;
            plusButton = refreshedPair.plusButton;
            menuEl = await openPlusMenu(plusButton, targetModel, doc, dom, isCancelled);
          }
        }
      }
      if (isCancelled()) {
        if (menuEl) await closePlusMenu(menuEl, plusButton, doc, dom);
        return { status: 'cancelled' };
      }
      if (!menuEl) {
        dom.restoreFocus(composerInput);
        if (optionalPlusPage) {
          dom.log(
            'info',
            SITE_KEY,
            'skip_optional_menu_not_opened',
            Object.assign({ targetModel }, describeButtonMeta(plusButton, dom))
          );
          return { status: 'skipped', reason: 'optional_menu_not_opened' };
        }
        const errText = msg(i18n, 'errGooglePlusMenuNotOpened', null, language);
        dom.log(
          'warn',
          SITE_KEY,
          'plus_menu_not_opened',
          Object.assign({ targetModel, toastMessage: errText }, describeButtonMeta(plusButton, dom))
        );
        toast.showToast(errText, { type: 'warning', language });
        return { status: 'failed', reason: 'plus_menu_not_opened' };
      }

      // 若命中的是无 role="menu" 的普通浮层 div，立即打标纳入隐身样式并在结束时清理
      const taggedStealth =
        typeof menuEl.setAttribute === 'function' && menuEl.getAttribute('data-gdm-stealth') !== '1';
      if (taggedStealth) {
        menuEl.setAttribute('data-gdm-stealth', '1');
      }

      try {
        const { allItems, modelItems } = extractModelItems(menuEl, dom);
        const scannedModels = extractCleanModelNames(modelItems, dom);

        // 若首页或「全部」页的 `+` 菜单仅包含上传附件项而没有任何模型区，静默关闭不报错
        if (optionalPlusPage && scannedModels.length === 0) {
          await closePlusMenu(menuEl, plusButton, doc, dom);
          dom.restoreFocus(composerInput);
          dom.log('info', SITE_KEY, 'skip_optional_no_models_in_menu', {
            visibleItems: allItems.map((el) => dom.getCleanText(el)),
          });
          return { status: 'skipped', reason: 'no_models_in_optional_menu' };
        }

        if (scannedModels.length > 0) {
          await config.saveScannedModels(SITE_KEY, scannedModels).catch(() => {});
        }

        const targetItem =
          findBestMatchingItem(modelItems, targetModel, dom) ||
          findBestMatchingItem(
            allItems.filter((el) => !NON_MODEL_ITEM_RE.test(dom.getCleanText(el))),
            targetModel,
            dom
          );

        if (!targetItem) {
          await closePlusMenu(menuEl, plusButton, doc, dom);
          dom.restoreFocus(composerInput);
          const errText = msg(i18n, 'errModelNotFound', { model: targetModel }, language);
          dom.log('warn', SITE_KEY, 'model_not_found', {
            targetModel,
            toastMessage: errText,
            scannedModels,
            visibleItems: allItems.map((el) => dom.getCleanText(el)),
          });
          toast.showToast(errText, { type: 'warning', language });
          return { status: 'failed', reason: 'model_not_found' };
        }

        if (dom.isElementDisabledOrLocked(targetItem)) {
          await closePlusMenu(menuEl, plusButton, doc, dom);
          dom.restoreFocus(composerInput);
          const errText = msg(i18n, 'errModelLocked', { model: targetModel }, language);
          dom.log('warn', SITE_KEY, 'model_locked', {
            targetModel,
            toastMessage: errText,
            itemText: dom.getCleanText(targetItem),
            scannedModels,
          });
          toast.showToast(errText, { type: 'warning', language });
          return { status: 'failed', reason: 'model_locked' };
        }

        if (dom.isElementSelected(targetItem)) {
          await closePlusMenu(menuEl, plusButton, doc, dom);
          dom.restoreFocus(composerInput);
          dom.log('info', SITE_KEY, 'already_matched', { targetModel, scannedModels });
          return { status: 'already_matched', scannedModels };
        }

        dom.safeClick(targetItem);
        await dom.waitFor(() => !dom.isVisible(menuEl), {
          timeoutMs: 900,
          intervalMs: 40,
          observeRoot: doc && doc.body,
          shouldAbort: isCancelled,
        });
        await closePlusMenu(menuEl, plusButton, doc, dom);
        dom.restoreFocus(composerInput);

        dom.log('info', SITE_KEY, 'switched', { targetModel, scannedModels });
        return { status: 'switched', scannedModels };
      } finally {
        if (taggedStealth && typeof menuEl.removeAttribute === 'function') {
          menuEl.removeAttribute('data-gdm-stealth');
        }
      }
    });
  }

  const adapter = {
    siteKey: SITE_KEY,
    isTargetHost,
    isActivePage,
    findComposerAndPlusButton,
    extractModelItems,
    extractCleanModelNames,
    apply,
  };

  GDM.googleAiModeAdapter = adapter;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = adapter;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
