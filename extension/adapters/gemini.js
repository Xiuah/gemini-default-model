(function (root) {
  'use strict';

  const GDM = (root.GDM = root.GDM || {});

  const SITE_KEY = 'gemini';
  const MENU_OVERLAY_SELECTOR =
    '[role="menu"], [role="listbox"], .mat-mdc-menu-panel, .cdk-overlay-pane';
  const MENU_ITEM_SELECTOR =
    '[role="menuitem"], [role="menuitemradio"], [role="option"], button.mat-mdc-menu-item, .mat-mdc-menu-item';

  const THINKING_TRIGGER_RE = /思考等级|thinking\s*level/i;
  const EXCLUDE_BUTTON_RE =
    /麦克风|microphone|语音|live|发送|send|submit|停止|stop|上传|upload|添加文件|添加图片|add\s*(?:file|image|photo)|工具|tools|打开菜单|侧边栏|navigation|drawer|新建对话|new\s*chat|更多选项|more\s*options/i;
  const MIC_BUTTON_RE = /麦克风|microphone|语音输入|voice\s*input|use\s*microphone/i;
  const KNOWN_MODEL_HINT_RE =
    /\b(hydrogen|helium|neon|carbon|gemini|pro|flash|thinking|fast|auto)\b|自动|日常帮助|更深入的分析|代码和复杂工作/i;
  const CHEVRON_HINT_RE =
    /keyboard_arrow_down|keyboard_arrow_up|expand_more|expand_less|arrow_drop_down|\^|▾|▴|⌄|⌃/i;
  const AGENT_PATH_RE = /^(?:\/u\/\d+)?\/agent(?:\/|$)/i;
  const EXPLICIT_MODEL_ARIA_RE =
    /^(?:选择|切换)?模型|切换模式|model\s*(?:selector|picker|switcher)|choose\s*(?:a\s*)?model|switch\s*model/i;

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
    return Boolean(l && l.hostname === 'gemini.google.com');
  }

  function isActivePage(loc) {
    const l = loc || (typeof location !== 'undefined' ? location : null);
    if (!isTargetHost(l)) return false;
    // Gemini Agent 标签页官方不支持手动选择模型，直接静默跳过
    if (AGENT_PATH_RE.test(l.pathname || '')) return false;
    return true;
  }

  function isInsideNavigationChrome(el) {
    if (!el) return false;
    if (typeof el.closest === 'function') {
      if (el.closest('nav, aside, [role="navigation"], bard-sidenav, side-navigation-content')) {
        return true;
      }
    }
    let cur = el;
    while (cur) {
      const tag = (cur.tagName || '').toLowerCase();
      const role = cur.getAttribute && cur.getAttribute('role');
      if (
        tag === 'nav' ||
        tag === 'aside' ||
        tag === 'bard-sidenav' ||
        tag === 'side-navigation-content' ||
        role === 'navigation'
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function detectButtonThinkingLevel(btn, dom) {
    if (!btn) return null;
    const text = dom.getCleanText(btn);
    if (!text) return null;
    // 兼容 Gemini 按钮相邻 span 拼接产生的无空格文案（如 "Neon高" / "Hydrogen高"）以及带空格中英文文案
    if (/(?:^|[\s·•\-/]|[A-Za-z0-9])低(?:$|[\s·•\-/])|(?:^|[\s·•\-/])low(?:$|[\s·•\-/])/i.test(text)) {
      return 'low';
    }
    if (/(?:^|[\s·•\-/]|[A-Za-z0-9])中(?:$|[\s·•\-/])|(?:^|[\s·•\-/])medium(?:$|[\s·•\-/])/i.test(text)) {
      return 'medium';
    }
    if (/(?:^|[\s·•\-/]|[A-Za-z0-9])高(?:$|[\s·•\-/])|(?:^|[\s·•\-/])high(?:$|[\s·•\-/])/i.test(text)) {
      return 'high';
    }
    return null;
  }

  function parseModelButtonState(btn, dom) {
    const d = dom || getDeps().dom;
    if (!btn || !d) return null;
    const raw = d.getCleanText(btn);
    if (!raw) return null;
    const thinkingLevel = detectButtonThinkingLevel(btn, d);
    const model = raw
      .replace(/(?:[\s·•\-/]+|(?<=[A-Za-z0-9]))[低中高](?=$|[\s·•\-/])/g, '')
      .replace(/(?:^|[\s·•\-/])(?:low|medium|high)(?:$|[\s·•\-/])/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!model) return null;
    return { raw, model, thinkingLevel };
  }

  function findAllComposerInputs(doc) {
    const { dom } = getDeps();
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return [];

    const selectors = [
      'rich-textarea [contenteditable="true"]',
      '[role="textbox"][contenteditable="true"]',
      '.ql-editor[contenteditable="true"]',
      'textarea[aria-label]',
    ];

    const seen = new Set();
    const list = [];
    for (const sel of selectors) {
      const nodes = d.querySelectorAll(sel);
      for (const el of nodes) {
        if (!seen.has(el) && dom.isVisible(el)) {
          seen.add(el);
          list.push(el);
        }
      }
    }
    return list;
  }

  function findComposerInput(doc) {
    return findAllComposerInputs(doc)[0] || null;
  }

  function getButtonLabelAndText(el, dom) {
    const aria = dom.normalizeText((el.getAttribute && el.getAttribute('aria-label')) || '');
    const title = dom.normalizeText((el.getAttribute && el.getAttribute('title')) || '');
    const text = dom.getCleanText(el);
    return { aria, title, text, combined: `${aria} ${title} ${text}`.trim() };
  }

  function isNearLeftOfMic(btn, micBtns) {
    if (!micBtns.length || typeof btn.getBoundingClientRect !== 'function') return false;
    const br = btn.getBoundingClientRect();
    if (!br || br.width <= 0 || br.height <= 0) return false;
    for (const mic of micBtns) {
      if (typeof mic.getBoundingClientRect !== 'function') continue;
      const mr = mic.getBoundingClientRect();
      if (!mr || mr.width <= 0 || mr.height <= 0) continue;
      const sameRow = Math.abs(br.top + br.height / 2 - (mr.top + mr.height / 2)) <= 36;
      const gap = mr.left - br.right;
      if (sameRow && gap >= -8 && gap <= 260) {
        return true;
      }
    }
    return false;
  }

  function scoreModelButton(btn, targetModel, micBtns, dom) {
    if (!dom.isVisible(btn)) return -1;
    if (isInsideNavigationChrome(btn)) return -1;
    const { aria, title, text, combined } = getButtonLabelAndText(btn, dom);

    if (text === '+' || text === '×') return -1;
    if (EXCLUDE_BUTTON_RE.test(aria) || EXCLUDE_BUTTON_RE.test(title)) return -1;
    if (!aria && EXCLUDE_BUTTON_RE.test(text)) return -1;

    let score = 0;

    const metaStr = [
      btn.tagName || '',
      typeof btn.className === 'string' ? btn.className : '',
      (btn.getAttribute && btn.getAttribute('data-test-id')) || '',
      btn.parentElement ? btn.parentElement.tagName || '' : '',
      btn.parentElement && btn.parentElement.getAttribute
        ? btn.parentElement.getAttribute('data-test-id') || ''
        : '',
    ].join(' ');

    if (/mode-switcher|model-selector|model-picker|bard-mode/i.test(metaStr)) {
      score += 60;
    }

    const hasPopup = btn.getAttribute && btn.getAttribute('aria-haspopup');
    const hasExpanded = btn.hasAttribute && btn.hasAttribute('aria-expanded');
    if (hasPopup === 'menu' || hasPopup === 'listbox' || hasPopup === 'true' || hasExpanded) {
      score += 35;
    }

    if (isNearLeftOfMic(btn, micBtns)) {
      score += 30;
    }

    if (targetModel && dom.scoreModelMatch(text, targetModel) > 0) {
      score += 30;
    } else if (KNOWN_MODEL_HINT_RE.test(combined)) {
      score += 25;
    }

    const rawText = (btn.textContent || '') + ' ' + aria;
    if (CHEVRON_HINT_RE.test(rawText)) {
      score += 10;
    }

    if (text.length > 0 && text.length <= 40) {
      score += 5;
    }

    return score;
  }

  function findModelButton(composerInput, targetModel, doc) {
    const { dom } = getDeps();
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return null;

    // 最优先：直接命中 Gemini 原生模型菜单按钮 data-test-id
    const directBtn = d.querySelector('button[data-test-id="bard-mode-menu-button"]');
    if (directBtn && dom.isVisible(directBtn) && !isInsideNavigationChrome(directBtn)) {
      return directBtn;
    }

    // 优先在输入框所属容器内定位（匹配输入框右侧、麦克风左侧的模型胶囊按钮），严禁越界爬入侧边栏/全局壳层
    if (composerInput) {
      let container = composerInput.parentElement;
      for (let depth = 0; depth < 6 && container && container !== d.body; depth++) {
        const tag = (container.tagName || '').toLowerCase();
        if (tag === 'main' || tag === 'body' || tag === 'html') break;
        const buttons = Array.from(container.querySelectorAll('button, [role="button"]')).filter(
          (b) => dom.isVisible(b) && !isInsideNavigationChrome(b)
        );
        if (buttons.length >= 2) {
          const micBtns = buttons.filter((b) => {
            const info = getButtonLabelAndText(b, dom);
            return MIC_BUTTON_RE.test(info.combined);
          });

          let best = null;
          let bestScore = 0;
          for (const btn of buttons) {
            const s = scoreModelButton(btn, targetModel, micBtns, dom);
            if (s > bestScore) {
              bestScore = s;
              best = btn;
            }
          }
          if (best && bestScore >= 30) {
            return best;
          }
        }
        container = container.parentElement;
      }
    }

    // 兜底：仅匹配显式模型切换器组件或语义清晰的模型按钮，严禁宽泛匹配侧边栏标题含“模型”的“更多选项”按钮
    const fallbackSelectors = [
      'bard-mode-switcher button',
      '[data-test-id*="bard-mode-switcher"] button',
      '[data-test-id*="mode-switcher"] button',
      '[data-test-id*="model-selector"] button',
    ];
    for (const sel of fallbackSelectors) {
      for (const el of d.querySelectorAll(sel)) {
        if (dom.isVisible(el) && !isInsideNavigationChrome(el)) return el;
      }
    }

    for (const el of d.querySelectorAll('button[aria-label]')) {
      if (!dom.isVisible(el) || isInsideNavigationChrome(el)) continue;
      const aria = dom.normalizeText((el.getAttribute && el.getAttribute('aria-label')) || '');
      if (EXCLUDE_BUTTON_RE.test(aria)) continue;
      if (EXPLICIT_MODEL_ARIA_RE.test(aria)) return el;
    }

    return null;
  }

  function getLeafMenuItems(panel, dom) {
    if (!panel || typeof panel.querySelectorAll !== 'function') return [];
    let raw = Array.from(panel.querySelectorAll(MENU_ITEM_SELECTOR)).filter((el) => dom.isVisible(el));
    if (raw.length === 0) {
      raw = Array.from(panel.querySelectorAll('button, [role="button"]')).filter((el) => dom.isVisible(el));
    }
    return raw.filter((el) => !raw.some((other) => other !== el && other.contains(el)));
  }

  function resolveMenuPanelFromOverlay(el, dom) {
    if (!el || !dom.isVisible(el)) return null;
    if (
      el.matches &&
      el.matches('[role="menu"], [role="listbox"], .mat-mdc-menu-panel')
    ) {
      return getLeafMenuItems(el, dom).length > 0 ? el : null;
    }
    const inner =
      el.querySelector && el.querySelector('[role="menu"], [role="listbox"], .mat-mdc-menu-panel');
    if (inner && dom.isVisible(inner) && getLeafMenuItems(inner, dom).length > 0) {
      return inner;
    }
    return getLeafMenuItems(el, dom).length > 0 ? el : null;
  }

  function getVisibleMenuPanels(doc, dom) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return [];
    const seen = new Set();
    const panels = [];
    for (const node of d.querySelectorAll(MENU_OVERLAY_SELECTOR)) {
      const panel = resolveMenuPanelFromOverlay(node, dom);
      if (panel && !seen.has(panel)) {
        seen.add(panel);
        panels.push(panel);
      }
    }
    return panels;
  }

  function extractModelNameFromItem(item, dom) {
    const lines = dom.getTextLines(item);
    if (lines.length === 0) return null;

    // Gemini 菜单常见格式：主标题（如“更深入的分析”/“日常帮助”）+ 副标题模型名（如“Neon”/“4 Hydrogen”）
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (/[A-Za-z]/.test(line)) {
        // 清理类似 "4 Hydrogen" 前置的孤立数字或图标前缀，保留 "2.5 Pro" 等带小数点版本号
        const cleaned = line.replace(/^(?:[✦★⚡◆●•]\s*|\d\s+)(?=[A-Za-z])/, '').trim();
        if (cleaned) return cleaned;
      }
    }

    // 若副标题为中文说明（如“自动 / 根据需求调整回答”），回退使用主标题
    return lines[0] || null;
  }

  function scanModelNames(modelItems, dom) {
    const names = [];
    for (const item of modelItems) {
      const extracted = extractModelNameFromItem(item, dom);
      if (extracted) names.push(extracted);
    }
    return names;
  }

  function isThinkingTrigger(item, dom) {
    const text = dom.getCleanText(item);
    return THINKING_TRIGGER_RE.test(text);
  }

  async function openMenuAndWait(triggerBtn, beforePanels, doc, dom, isCancelled) {
    const beforeSet = new Set(beforePanels);
    dom.safeClick(triggerBtn);

    return dom.waitFor(
      () => {
        const controlsId = triggerBtn.getAttribute && triggerBtn.getAttribute('aria-controls');
        if (controlsId && doc && typeof doc.getElementById === 'function') {
          const controlled = doc.getElementById(controlsId);
          const resolved = resolveMenuPanelFromOverlay(controlled, dom);
          if (resolved && !beforeSet.has(resolved)) return resolved;
        }
        const current = getVisibleMenuPanels(doc, dom);
        for (let i = current.length - 1; i >= 0; i--) {
          if (!beforeSet.has(current[i])) return current[i];
        }
        return null;
      },
      {
        timeoutMs: 1800,
        intervalMs: 40,
        observeRoot: doc && doc.body,
        shouldAbort: isCancelled,
      }
    );
  }

  async function openThinkingSubmenu(thinkingTrigger, mainPanel, doc, dom, isCancelled) {
    const beforeSet = new Set(getVisibleMenuPanels(doc, dom));
    beforeSet.add(mainPanel);

    const findSubmenu = () => {
      const current = getVisibleMenuPanels(doc, dom);
      for (let i = current.length - 1; i >= 0; i--) {
        if (!beforeSet.has(current[i]) && getLeafMenuItems(current[i], dom).length > 0) {
          return current[i];
        }
      }
      return null;
    };

    // Angular Material 二级菜单通常支持 hover 展开，先尝试 hover 避免二次点击把菜单切换关闭
    dom.triggerHover(thinkingTrigger);
    const hovered = await dom.waitFor(findSubmenu, {
      timeoutMs: 260,
      intervalMs: 40,
      observeRoot: doc && doc.body,
      shouldAbort: isCancelled,
    });
    if (hovered || (typeof isCancelled === 'function' && isCancelled())) return hovered;

    dom.safeClick(thinkingTrigger);
    const clicked = await dom.waitFor(findSubmenu, {
      timeoutMs: 1000,
      intervalMs: 40,
      observeRoot: doc && doc.body,
      shouldAbort: isCancelled,
    });
    if (clicked || (typeof isCancelled === 'function' && isCancelled())) return clicked;

    // 兜底：部分 Angular Material 刚重开主菜单瞬间首次点击可能被吞，补发 ArrowRight 与二次点击
    if (typeof thinkingTrigger.focus === 'function') {
      try {
        thinkingTrigger.focus();
      } catch (_err) {
        // 忽略聚焦失败
      }
    }
    if (typeof KeyboardEvent === 'function' && typeof thinkingTrigger.dispatchEvent === 'function') {
      try {
        thinkingTrigger.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, bubbles: true, cancelable: true })
        );
      } catch (_err) {
        // 忽略事件派发失败
      }
    }
    const arrowOpened = await dom.waitFor(findSubmenu, {
      timeoutMs: 300,
      intervalMs: 40,
      observeRoot: doc && doc.body,
      shouldAbort: isCancelled,
    });
    if (arrowOpened || (typeof isCancelled === 'function' && isCancelled())) return arrowOpened;

    dom.safeClick(thinkingTrigger);
    return dom.waitFor(findSubmenu, {
      timeoutMs: 900,
      intervalMs: 40,
      observeRoot: doc && doc.body,
      shouldAbort: isCancelled,
    });
  }

  function getVisibleBackdrops(doc, dom, initialBackdropSet) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    return Array.from(doc.querySelectorAll('.cdk-overlay-backdrop')).filter(
      (el) => dom.isVisible(el) && (!initialBackdropSet || !initialBackdropSet.has(el))
    );
  }

  async function closeAllMenus(doc, dom, initialPanelSet, initialBackdropSet) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return;

    for (let attempt = 0; attempt < 4; attempt++) {
      const openPanels = getVisibleMenuPanels(d, dom).filter(
        (p) => !initialPanelSet || !initialPanelSet.has(p)
      );
      const openBackdrops = getVisibleBackdrops(d, dom, initialBackdropSet);

      if (openPanels.length === 0 && openBackdrops.length === 0) return;

      // 同时向菜单节点与 document.body 派发 Escape，防止节点已卸载时事件无法冒泡至 Angular CDK
      if (openPanels.length > 0) {
        dom.pressEscape(openPanels[openPanels.length - 1]);
      }
      if (d.body) {
        dom.pressEscape(d.body);
      }
      await dom.sleep(40);

      const remainingPanels = getVisibleMenuPanels(d, dom).filter(
        (p) => !initialPanelSet || !initialPanelSet.has(p)
      );
      const remainingBackdrops = getVisibleBackdrops(d, dom, initialBackdropSet);
      if (remainingPanels.length === 0 && remainingBackdrops.length === 0) return;

      // 即使菜单已消失，若仍有残留透明遮罩 .cdk-overlay-backdrop，必须点击最顶层遮罩彻底解除拦截
      if (remainingBackdrops.length > 0) {
        dom.safeClick(remainingBackdrops[remainingBackdrops.length - 1]);
        await dom.sleep(40);
      }
    }
  }

  function findBestMatchingItem(items, scorer) {
    let bestItem = null;
    let bestScore = 0;
    for (const item of items) {
      const s = scorer(item);
      if (s > bestScore) {
        bestScore = s;
        bestItem = item;
      }
    }
    return bestItem;
  }

  function describeButtonMeta(btn, dom) {
    if (!btn) return {};
    return {
      buttonText: dom.getCleanText(btn),
      buttonAria: dom.normalizeText((btn.getAttribute && btn.getAttribute('aria-label')) || ''),
      buttonTag: (btn.tagName || '').toLowerCase(),
      buttonTestId: (btn.getAttribute && btn.getAttribute('data-test-id')) || '',
    };
  }

  function isModelButtonReady(btn, dom) {
    if (!btn || !dom.isVisible(btn)) return false;
    if (btn.disabled === true) return false;
    if (btn.hasAttribute && btn.hasAttribute('disabled')) return false;
    if (btn.getAttribute && btn.getAttribute('aria-disabled') === 'true') return false;
    if (btn.getAttribute && btn.getAttribute('aria-busy') === 'true') return false;
    // 确保不是尚未水合文案的骨架占位按钮
    const label = dom.getCleanText(btn) || dom.normalizeText((btn.getAttribute && btn.getAttribute('aria-label')) || '');
    return label.length > 0;
  }

  function findReadyComposerAndModelButton(doc, targetModel, dom) {
    const inputs = findAllComposerInputs(doc);
    for (const composerInput of inputs) {
      const modelBtn = findModelButton(composerInput, targetModel, doc);
      if (isModelButtonReady(modelBtn, dom)) {
        return { composerInput, modelBtn };
      }
    }
    return null;
  }

  async function executeSwitchOnce(ctx) {
    const {
      doc,
      dom,
      config,
      toast,
      i18n,
      language,
      targetModel,
      levelMeta,
      skipThinkingLevel,
      composerInput,
      initialPanels,
      initialPanelSet,
      initialBackdropSet,
      isCancelled,
    } = ctx;

    let modelBtn = ctx.modelBtn;
    const levelLabel =
      i18n && typeof i18n.getThinkingLevelDisplay === 'function'
        ? i18n.getThinkingLevelDisplay(levelMeta.key, language)
        : levelMeta.labelZh;

    const abortIfCancelled = async () => {
      if (!isCancelled()) return false;
      await closeAllMenus(doc, dom, initialPanelSet, initialBackdropSet);
      return true;
    };

    const failAndCleanup = async (reason, message, extra) => {
      const btnMeta = describeButtonMeta(modelBtn, dom);
      await closeAllMenus(doc, dom, initialPanelSet, initialBackdropSet);
      if (isCancelled()) return { status: 'cancelled' };
      dom.restoreFocus(composerInput);
      dom.log(
        'warn',
        SITE_KEY,
        reason,
        Object.assign(
          { targetModel, thinkingLevel: levelMeta.key, toastMessage: message },
          btnMeta,
          extra || {}
        )
      );
      toast.showToast(message, { type: 'warning', language });
      return { status: 'failed', reason };
    };

    return dom.withStealthMenus(doc, async () => {
      if (await abortIfCancelled()) return { status: 'cancelled' };

      // 第 1 步：打开模型菜单、扫描可见模型并切换至目标模型
      let mainPanel = await openMenuAndWait(modelBtn, initialPanels, doc, dom, isCancelled);
      if (!mainPanel && !isCancelled()) {
        await dom.sleepCancelable(140, isCancelled);
        if (await abortIfCancelled()) return { status: 'cancelled' };
        const refreshed = findReadyComposerAndModelButton(doc, targetModel, dom);
        modelBtn = (refreshed && refreshed.modelBtn) || modelBtn;
        mainPanel = await openMenuAndWait(modelBtn, getVisibleMenuPanels(doc, dom), doc, dom, isCancelled);
      }
      if (await abortIfCancelled()) return { status: 'cancelled' };
      if (!mainPanel) {
        return failAndCleanup('menu_not_opened', msg(i18n, 'errGeminiMenuNotOpened', null, language), {
          buttonText: dom.getCleanText(modelBtn),
        });
      }

      let allItems = getLeafMenuItems(mainPanel, dom);
      let modelItems = allItems.filter((item) => !isThinkingTrigger(item, dom));
      const scannedModels = scanModelNames(modelItems, dom);
      if (scannedModels.length > 0) {
        await config.saveScannedModels(SITE_KEY, scannedModels).catch(() => {});
      }

      const targetModelItem = findBestMatchingItem(modelItems, (item) =>
        dom.scoreModelMatch(item, targetModel)
      );

      if (!targetModelItem) {
        return failAndCleanup(
          'model_not_found',
          msg(i18n, 'errModelNotFound', { model: targetModel }, language),
          {
            scannedModels,
            visibleItems: allItems.map((el) => dom.getCleanText(el)),
          }
        );
      }

      if (dom.isElementDisabledOrLocked(targetModelItem)) {
        return failAndCleanup(
          'model_locked',
          msg(i18n, 'errModelLocked', { model: targetModel }, language),
          {
            itemText: dom.getCleanText(targetModelItem),
            scannedModels,
          }
        );
      }

      // 优先以菜单内明确的选中态为准，防止频繁切会时按钮残留上一会话文案导致误判
      const anyItemExplicitlySelected = modelItems.some((item) => dom.isElementSelected(item));
      const modelAlreadySelected = anyItemExplicitlySelected
        ? dom.isElementSelected(targetModelItem)
        : dom.scoreModelMatch(modelBtn, targetModel) > 0;

      let modelChanged = false;
      if (!modelAlreadySelected) {
        dom.safeClick(targetModelItem);
        modelChanged = true;

        // 等待菜单收起，并确认模型按钮更新（避免 Angular 退出动画或状态更新尚未完成）
        await dom.waitFor(() => !dom.isVisible(mainPanel), {
          timeoutMs: 1000,
          intervalMs: 40,
          observeRoot: doc && doc.body,
          shouldAbort: isCancelled,
        });
        if (await abortIfCancelled()) return { status: 'cancelled' };

        await dom.waitFor(
          () => {
            const liveBtn = findModelButton(findComposerInput(doc) || composerInput, targetModel, doc) || modelBtn;
            return dom.scoreModelMatch(liveBtn, targetModel) > 0;
          },
          { timeoutMs: 700, intervalMs: 40, observeRoot: doc && doc.body, shouldAbort: isCancelled }
        );
        await dom.sleepCancelable(60, isCancelled);
      }

      if (await abortIfCancelled()) return { status: 'cancelled' };

      // 重新获取最新按钮引用，防止切换模型或会话后旧 DOM 节点已被 Angular 替换
      const liveComposer = findComposerInput(doc) || composerInput;
      modelBtn = findModelButton(liveComposer, targetModel, doc) || modelBtn;

      // 若恢复的是不带独立思考等级的原模型，或按钮已明确显示目标思考等级（如切回 Neon 后按钮已直接是 "Neon高"），跳过第 2 步直接收尾
      const currentBtnLevel = detectButtonThinkingLevel(modelBtn, dom);
      if (skipThinkingLevel || currentBtnLevel === levelMeta.key) {
        await closeAllMenus(doc, dom, initialPanelSet, initialBackdropSet);
        await dom.sleepCancelable(25, isCancelled);
        if (!isCancelled()) {
          dom.restoreFocus(findComposerInput(doc) || liveComposer);
        }
        const finalBtn = findModelButton(findComposerInput(doc) || liveComposer, targetModel, doc) || modelBtn;
        return {
          status: modelChanged ? 'switched' : 'already_matched',
          modelChanged,
          thinkingChanged: false,
          scannedModels,
          buttonText: dom.getCleanText(finalBtn),
        };
      }

      // 第 2 步：确保思考等级二级菜单选中目标档位
      if (!dom.isVisible(mainPanel)) {
        mainPanel = await openMenuAndWait(modelBtn, getVisibleMenuPanels(doc, dom), doc, dom, isCancelled);
        if (!mainPanel && !isCancelled()) {
          await dom.sleepCancelable(140, isCancelled);
          if (await abortIfCancelled()) return { status: 'cancelled' };
          modelBtn = findModelButton(findComposerInput(doc) || liveComposer, targetModel, doc) || modelBtn;
          mainPanel = await openMenuAndWait(modelBtn, getVisibleMenuPanels(doc, dom), doc, dom, isCancelled);
        }
        if (await abortIfCancelled()) return { status: 'cancelled' };
        if (!mainPanel) {
          return failAndCleanup(
            'menu_reopen_failed',
            msg(i18n, 'errMenuReopenFailed', { model: targetModel, level: levelLabel }, language),
            { modelChanged }
          );
        }
        allItems = getLeafMenuItems(mainPanel, dom);
      }

      const thinkingTrigger = allItems.find((item) => isThinkingTrigger(item, dom));
      // 部分模式（如“任务”界面）或模型本身不提供“思考等级”入口，静默收尾不弹误报提示
      if (!thinkingTrigger) {
        await closeAllMenus(doc, dom, initialPanelSet, initialBackdropSet);
        await dom.sleepCancelable(25, isCancelled);
        if (!isCancelled()) {
          dom.restoreFocus(findComposerInput(doc) || liveComposer);
        }
        const finalBtn = findModelButton(findComposerInput(doc) || liveComposer, targetModel, doc) || modelBtn;
        return {
          status: modelChanged ? 'switched' : 'already_matched',
          modelChanged,
          thinkingChanged: false,
          thinkingSupported: false,
          scannedModels,
          buttonText: dom.getCleanText(finalBtn),
        };
      }

      if (dom.isElementDisabledOrLocked(thinkingTrigger)) {
        return failAndCleanup(
          'thinking_trigger_unavailable',
          msg(i18n, 'errThinkingUnavailable', { level: levelLabel }, language),
          { modelChanged, visibleItems: allItems.map((el) => dom.getCleanText(el)) }
        );
      }

      const submenuPanel = await openThinkingSubmenu(thinkingTrigger, mainPanel, doc, dom, isCancelled);
      if (await abortIfCancelled()) return { status: 'cancelled' };
      if (!submenuPanel) {
        return failAndCleanup(
          'thinking_submenu_not_opened',
          msg(i18n, 'errThinkingSubmenuNotOpened', { level: levelLabel }, language),
          { modelChanged }
        );
      }

      const submenuItems = getLeafMenuItems(submenuPanel, dom);
      const targetLevelItem = findBestMatchingItem(submenuItems, (item) =>
        dom.scoreLabelMatch(item, levelMeta.aliases)
      );

      if (!targetLevelItem) {
        return failAndCleanup(
          'thinking_level_not_found',
          msg(i18n, 'errThinkingLevelNotFound', { level: levelLabel }, language),
          {
            modelChanged,
            submenuItems: submenuItems.map((el) => dom.getCleanText(el)),
          }
        );
      }

      if (dom.isElementDisabledOrLocked(targetLevelItem)) {
        return failAndCleanup(
          'thinking_level_locked',
          msg(i18n, 'errThinkingLevelLocked', { level: levelLabel }, language),
          { modelChanged, itemText: dom.getCleanText(targetLevelItem) }
        );
      }

      let thinkingChanged = false;
      const btnLevelBefore = detectButtonThinkingLevel(modelBtn, dom);
      // 若按钮文案明确显示了其他思考等级（如“Neon 高”而目标为“中”），即使菜单项选中态检测误报也必须点击目标档位
      const levelAlreadySelected =
        (btnLevelBefore === null || btnLevelBefore === levelMeta.key) &&
        dom.isElementSelected(targetLevelItem);

      if (!levelAlreadySelected) {
        dom.safeClick(targetLevelItem);
        thinkingChanged = true;
        await dom.waitFor(
          () =>
            getVisibleMenuPanels(doc, dom).filter((p) => !initialPanelSet.has(p)).length === 0,
          {
            timeoutMs: 900,
            intervalMs: 40,
            observeRoot: doc && doc.body,
            shouldAbort: isCancelled,
          }
        );

        // 若按钮本身会展示思考等级（如“Neon 高”->“Neon 中”），等待按钮文案同步更新
        if (btnLevelBefore !== null && !isCancelled()) {
          await dom.waitFor(
            () => {
              const liveBtn = findModelButton(findComposerInput(doc) || liveComposer, targetModel, doc) || modelBtn;
              const currentLevel = detectButtonThinkingLevel(liveBtn, dom);
              return currentLevel === levelMeta.key;
            },
            {
              timeoutMs: 700,
              intervalMs: 40,
              observeRoot: doc && doc.body,
              shouldAbort: isCancelled,
            }
          );
        }
      }

      await closeAllMenus(doc, dom, initialPanelSet, initialBackdropSet);
      await dom.sleepCancelable(25, isCancelled);
      if (!isCancelled()) {
        dom.restoreFocus(findComposerInput(doc) || liveComposer);
      }

      const finalBtn = findModelButton(findComposerInput(doc) || liveComposer, targetModel, doc) || modelBtn;
      const status = modelChanged || thinkingChanged ? 'switched' : 'already_matched';
      return {
        status,
        modelChanged,
        thinkingChanged,
        scannedModels,
        buttonText: dom.getCleanText(finalBtn),
      };
    });
  }

  function isButtonMismatched(btn, targetModel, levelMeta, skipThinkingLevel, dom) {
    if (!btn) return false;
    if (dom.scoreModelMatch(btn, targetModel) === 0) return true;
    if (!skipThinkingLevel) {
      const detectedLevel = detectButtonThinkingLevel(btn, dom);
      if (detectedLevel !== null && detectedLevel !== levelMeta.key) return true;
    }
    return false;
  }

  async function apply(settings, options) {
    const { config, dom, toast, i18n } = getDeps();
    const opts = options || {};
    const doc = opts.doc || (typeof document !== 'undefined' ? document : null);
    const loc = opts.loc || (typeof location !== 'undefined' ? location : null);
    const language = settings.language || 'auto';
    // 默认 0 = 事件驱动就绪等待：模型切换按钮未完全加载前静默监听等待，绝不提前超时报错
    const waitTimeoutMs = typeof opts.waitTimeoutMs === 'number' ? opts.waitTimeoutMs : 0;
    const isCancelled = typeof opts.isCancelled === 'function' ? opts.isCancelled : () => false;
    const hasUserInteracted =
      typeof opts.hasUserInteracted === 'function' ? opts.hasUserInteracted : () => false;
    const postVerifyDelayMs =
      typeof opts.postVerifyDelayMs === 'number' ? opts.postVerifyDelayMs : 1800;
    const skipThinkingLevel = Boolean(opts.skipThinkingLevel);
    const reasonTag = typeof opts.reasonTag === 'string' ? opts.reasonTag : '';

    if (!settings.geminiEnabled) {
      return { status: 'disabled' };
    }

    if (loc && !isActivePage(loc)) {
      dom.log('info', SITE_KEY, 'skip_unsupported_route', {});
      return { status: 'skipped', reason: 'unsupported_route' };
    }

    const targetModel = config.normalizeTargetModel(settings.targetModel);
    const levelMeta = config.getThinkingLevelMeta(settings.geminiThinkingLevel);

    // 等待页面上输入框与模型切换按钮真正挂载、可见且可交互后再执行（页面未加载完绝不报错）
    const readyPair = await dom.waitFor(() => findReadyComposerAndModelButton(doc, targetModel, dom), {
      timeoutMs: waitTimeoutMs,
      intervalMs: waitTimeoutMs > 0 ? 100 : 350,
      observeRoot: doc && doc.body,
      shouldAbort: isCancelled,
    });

    if (isCancelled()) {
      return { status: 'cancelled' };
    }

    if (!readyPair) {
      dom.log('info', SITE_KEY, 'skip_not_ready', { targetModel });
      return { status: 'skipped', reason: 'not_ready' };
    }

    const { composerInput, modelBtn } = readyPair;

    // 若用户此时已手动打开了某个菜单，避免打断用户操作
    const initialPanels = getVisibleMenuPanels(doc, dom);
    if (initialPanels.length > 0) {
      dom.log('info', SITE_KEY, 'skip_menu_already_open', { openPanels: initialPanels.length });
      return { status: 'skipped', reason: 'menu_already_open' };
    }
    const initialPanelSet = new Set(initialPanels);
    const initialBackdropSet = new Set(getVisibleBackdrops(doc, dom));

    let result = await executeSwitchOnce({
      doc,
      dom,
      config,
      toast,
      i18n,
      language,
      targetModel,
      levelMeta,
      skipThinkingLevel,
      composerInput,
      modelBtn,
      initialPanels,
      initialPanelSet,
      initialBackdropSet,
      isCancelled,
    });

    if (result.status === 'cancelled' || result.status === 'failed') {
      return result;
    }

    const effectiveSkipThinking = skipThinkingLevel || result.thinkingSupported === false;

    // 异步回写监听：在 postVerifyDelayMs 窗口内实时监听按钮回退，一旦发现回退且用户未做任何手动交互，立即静默补切一次
    if (postVerifyDelayMs > 0 && !isCancelled() && !hasUserInteracted()) {
      const revertedPair = await dom.waitFor(
        () => {
          const livePair = findReadyComposerAndModelButton(doc, targetModel, dom);
          if (!livePair) return null;
          if (getVisibleMenuPanels(doc, dom).length > 0) return null;
          return isButtonMismatched(livePair.modelBtn, targetModel, levelMeta, effectiveSkipThinking, dom)
            ? livePair
            : null;
        },
        {
          timeoutMs: postVerifyDelayMs,
          intervalMs: 120,
          observeRoot: doc && doc.body,
          shouldAbort: () => isCancelled() || hasUserInteracted(),
        }
      );

      if (revertedPair && !isCancelled() && !hasUserInteracted()) {
        dom.log('info', SITE_KEY, 'post_hydration_retry', {
          targetModel,
          thinkingLevel: effectiveSkipThinking ? null : levelMeta.key,
          buttonText: dom.getCleanText(revertedPair.modelBtn),
        });
        result = await executeSwitchOnce({
          doc,
          dom,
          config,
          toast,
          i18n,
          language,
          targetModel,
          levelMeta,
          skipThinkingLevel: effectiveSkipThinking,
          composerInput: revertedPair.composerInput,
          modelBtn: revertedPair.modelBtn,
          initialPanels: [],
          initialPanelSet: new Set(),
          initialBackdropSet: new Set(getVisibleBackdrops(doc, dom)),
          isCancelled,
        });
        if (result.status === 'cancelled' || result.status === 'failed') {
          return result;
        }
      }
    }

    dom.log('info', SITE_KEY, reasonTag || result.status, {
      targetModel,
      thinkingLevel: effectiveSkipThinking ? null : levelMeta.key,
      modelChanged: result.modelChanged,
      thinkingChanged: result.thinkingChanged,
      buttonText: result.buttonText,
      scannedModels: result.scannedModels,
    });

    return result;
  }

  const adapter = {
    siteKey: SITE_KEY,
    isTargetHost,
    isActivePage,
    findComposerInput,
    findModelButton,
    findReadyComposerAndModelButton: (doc, targetModel) =>
      findReadyComposerAndModelButton(doc, targetModel, getDeps().dom),
    getVisibleMenuPanels: (doc) => getVisibleMenuPanels(doc, getDeps().dom),
    detectButtonThinkingLevel,
    parseModelButtonState,
    extractModelNameFromItem,
    apply,
  };

  GDM.geminiAdapter = adapter;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = adapter;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
