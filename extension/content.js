(function (root) {
  'use strict';

  const GDM = (root.GDM = root.GDM || {});

  const PROMOTION_WINDOW_MS = 15000;
  const MANUAL_MENU_WINDOW_MS = 4500;
  const OLD_CHAT_SETTLE_MS = 2200;
  const RECOVERY_BURST_WINDOW_MS = 5000;
  const MAX_RECOVERIES_IN_BURST = 2;
  const NEW_CHAT_RE = /^(?:新建对话|新对话|发起新对话|开始新对话|new\s*chat|start\s*(?:a\s*)?new\s*chat)$/i;
  const SEND_BTN_RE = /发送|提交|send|submit/i;

  function normalizePathname(pathname) {
    if (!pathname) return '/';
    const cleaned = pathname.replace(/\/+$/, '');
    return cleaned || '/';
  }

  function describeGeminiRoute(loc) {
    const path = normalizePathname(loc.pathname || '/');
    // Gemini Agent 页面不支持手动选择模型，直接静默忽略
    if (/^(?:\/u\/\d+)?\/agent(?:\/|$)/i.test(path)) {
      return null;
    }
    const appChatMatch = path.match(/^(?:\/u\/\d+)?\/app\/([^/?#]+)$/);
    if (appChatMatch) {
      return { type: 'chat', baseKey: `gemini:chat:${appChatMatch[1]}` };
    }
    const gemChatMatch = path.match(/^(?:\/u\/\d+)?\/gem\/([^/?#]+)\/([^/?#]+)$/);
    if (gemChatMatch) {
      return { type: 'chat', baseKey: `gemini:gem:${gemChatMatch[1]}:${gemChatMatch[2]}` };
    }
    if (/^(?:\/u\/\d+)?\/app$/.test(path) || /^(?:\/u\/\d+)?\/gem\/[^/?#]+$/.test(path)) {
      return { type: 'new', baseKey: `gemini:new:${path}` };
    }
    return { type: 'other', baseKey: `gemini:other:${path}` };
  }

  function describeGoogleAiModeRoute(loc, adapter, doc) {
    if (!adapter || !adapter.isActivePage(loc, doc)) {
      return null;
    }
    const path = normalizePathname(loc.pathname || '/');
    let udm = '';
    let q = '';
    let mtid = '';
    let ct = '';
    try {
      const params = new URLSearchParams(loc.search || '');
      udm = params.get('udm') || '';
      q = (params.get('q') || '').trim();
      mtid = params.get('mtid') || '';
      ct = params.get('ct') || '';
    } catch (_err) {
      // 忽略异常 query
    }

    const hasConversationIdentity = Boolean(q || mtid || ct);
    const baseKey = `googleAiMode:${path}?udm=${udm}&q=${q}&mtid=${mtid}&ct=${ct}`;
    return {
      type: hasConversationIdentity ? 'chat' : 'new',
      baseKey,
    };
  }

  function createSessionController(deps) {
    const adapter = deps.adapter;
    const config = deps.config;
    const dom = deps.dom;
    const getLocation = deps.getLocation || (() => (typeof location !== 'undefined' ? location : null));
    const getDocument = deps.getDocument || (() => (typeof document !== 'undefined' ? document : null));
    const nowFn = deps.now || (() => Date.now());
    const oldChatSettleMs =
      typeof deps.oldChatSettleMs === 'number' ? deps.oldChatSettleMs : OLD_CHAT_SETTLE_MS;
    const manualMenuWindowMs =
      typeof deps.manualMenuWindowMs === 'number' ? deps.manualMenuWindowMs : MANUAL_MENU_WINDOW_MS;
    const recoveryBurstWindowMs =
      typeof deps.recoveryBurstWindowMs === 'number'
        ? deps.recoveryBurstWindowMs
        : RECOVERY_BURST_WINDOW_MS;

    // 按「当前驻留会话访问」去重：
    // - Gemini：仅对新发起的会话（route.type === 'new'）自动应用默认模型与思考等级；旧会话不改其原有配置；
    // - 同时跟踪当前会话原本使用的模型与思考等级，若模型繁忙被谷歌自动切走则自动切回原配置。
    let visitEpoch = 0;
    const handledSessions = new Set();
    let lastRoute = null;
    let lastEffectiveKey = null;
    let inFlightKey = null;
    let activeRunSeq = 0;
    let activeRunPromise = Promise.resolve();
    let lastSubmitAt = 0;
    let lastHistoryNavClickAt = 0;
    let lastUserInteractionAt = 0;
    let lastManualModelMenuAt = 0;

    // Gemini 繁忙降级自动恢复状态（滑动时间窗口防短时死循环，避免长期误锁）
    let expectedGeminiState = null; // { model, thinkingLevel, raw }
    let routeSettlingUntil = 0;
    let recentRecoveryTimes = [];
    let recoveryBlockedUntilNextAction = false;
    let isSwitchingInternally = false;

    function describeCurrentRoute(loc, doc) {
      if (!loc || !adapter) return null;
      if (adapter.siteKey === 'gemini') {
        return describeGeminiRoute(loc);
      }
      if (adapter.siteKey === 'googleAiMode') {
        return describeGoogleAiModeRoute(loc, adapter, doc);
      }
      return null;
    }

    function readLiveGeminiState(doc) {
      if (
        adapter.siteKey !== 'gemini' ||
        typeof adapter.findReadyComposerAndModelButton !== 'function' ||
        typeof adapter.parseModelButtonState !== 'function'
      ) {
        return null;
      }
      const pair = adapter.findReadyComposerAndModelButton(doc);
      if (!pair || !pair.modelBtn) return null;
      return adapter.parseModelButtonState(pair.modelBtn, dom);
    }

    function recordPromptSubmit(ts) {
      const now = typeof ts === 'number' ? ts : nowFn();
      lastSubmitAt = now;
      recentRecoveryTimes = [];
      recoveryBlockedUntilNextAction = false;

      // 用户在旧会话刚打开便发消息时，立刻把发消息瞬间按钮上显示的模型与思考等级锁定为基线
      if (adapter.siteKey === 'gemini') {
        const live = readLiveGeminiState(getDocument());
        if (live) {
          expectedGeminiState = live;
          routeSettlingUntil = 0;
        }
      }
    }

    function recordHistoryNavClick(ts) {
      lastHistoryNavClickAt = typeof ts === 'number' ? ts : nowFn();
    }

    function recordUserInteraction(ts) {
      lastUserInteractionAt = typeof ts === 'number' ? ts : nowFn();
    }

    function recordManualModelMenuAction(ts) {
      lastManualModelMenuAt = typeof ts === 'number' ? ts : nowFn();
      recentRecoveryTimes = [];
      recoveryBlockedUntilNextAction = false;
    }

    function recordNewChatIntent() {
      visitEpoch += 1;
      expectedGeminiState = null;
      routeSettlingUntil = 0;
      recentRecoveryTimes = [];
      recoveryBlockedUntilNextAction = false;
    }

    function isSameGeminiState(a, b) {
      if (!a || !b) return false;
      if (a.model.toLowerCase() !== b.model.toLowerCase()) return false;
      if (a.thinkingLevel && b.thinkingLevel && a.thinkingLevel !== b.thinkingLevel) return false;
      if (a.thinkingLevel && !b.thinkingLevel) return false;
      return true;
    }

    function resolveSessionKey(route) {
      if (!route) return null;
      const now = nowFn();
      const recentSubmitWithoutHistoryNav =
        lastSubmitAt > 0 &&
        now - lastSubmitAt <= PROMOTION_WINDOW_MS &&
        lastHistoryNavClickAt < lastSubmitAt;

      // 保护用户手动覆盖并继承当前会话期望模型：
      // 1) Gemini 从 /app 发送首条消息自动升格为 /app/<newId> 时，沿用原会话状态与期望模型
      // 2) Google AI 模式同一会话内追问导致 URL 参数更新时，沿用原会话状态不重切
      if (
        lastRoute &&
        lastEffectiveKey &&
        route.baseKey !== lastRoute.baseKey &&
        recentSubmitWithoutHistoryNav
      ) {
        const isGeminiPromotion =
          adapter.siteKey === 'gemini' && lastRoute.type === 'new' && route.type === 'chat';
        const isGoogleFollowUp = adapter.siteKey === 'googleAiMode';

        if (
          (isGeminiPromotion || isGoogleFollowUp) &&
          (handledSessions.has(lastEffectiveKey) || inFlightKey === lastEffectiveKey)
        ) {
          const inheritedKey = `${route.baseKey}#${visitEpoch}`;
          handledSessions.add(inheritedKey);
          lastRoute = route;
          lastEffectiveKey = inheritedKey;
          return { sessionKey: inheritedKey, inherited: true, routeChanged: false };
        }
      }

      const routeChanged = !lastRoute || lastRoute.baseKey !== route.baseKey;
      const isInitialPageLoad = !lastRoute;
      if (routeChanged) {
        visitEpoch += 1;
        if (adapter.siteKey === 'gemini') {
          // 仅在 SPA 站内切换到另一个历史会话时留出 1.8s 水合窗口（避免误采上一会话残留按钮）；
          // 页面首次冷加载/刷新时不存在上一会话残留，按钮就绪即可立刻记录基线
          expectedGeminiState = null;
          recentRecoveryTimes = [];
          recoveryBlockedUntilNextAction = false;
          routeSettlingUntil = !isInitialPageLoad && route.type !== 'new' ? now + oldChatSettleMs : 0;
        }
      }
      const effectiveKey = `${route.baseKey}#${visitEpoch}`;

      lastRoute = route;
      lastEffectiveKey = effectiveKey;
      return { sessionKey: effectiveKey, inherited: false, routeChanged };
    }

    async function evaluate(overrideLoc) {
      const loc = overrideLoc || getLocation();
      const doc = getDocument();
      const route = describeCurrentRoute(loc, doc);

      if (!route) {
        // 切入不支持路由（如 /agent）或离开 AI 模式时，中止正在等待的旧会话任务
        activeRunSeq += 1;
        lastRoute = null;
        lastEffectiveKey = null;
        expectedGeminiState = null;
        routeSettlingUntil = 0;
        return { action: 'inactive' };
      }

      const resolved = resolveSessionKey(route);
      if (!resolved) return { action: 'inactive' };

      const { sessionKey, inherited } = resolved;
      if (inherited) {
        dom.log('info', adapter.siteKey, 'inherit_handled_after_submit', { sessionKey });
        return { action: 'inherited', sessionKey };
      }

      // Gemini 旧会话（非新发起的会话）不自动改动其原有模型和思考等级，仅在稳定后记录基线供繁忙降级恢复使用
      if (adapter.siteKey === 'gemini' && route.type !== 'new') {
        activeRunSeq += 1;
        handledSessions.add(sessionKey);
        return { action: 'skipped_existing_chat', sessionKey };
      }

      if (handledSessions.has(sessionKey) || inFlightKey === sessionKey) {
        return { action: 'already_handled', sessionKey };
      }

      // 新会话到来时递增代次，使正在运行中的旧会话切换立即感知取消并清理菜单，严禁并发抢占 DOM
      const mySeq = ++activeRunSeq;
      const runStartedAt = nowFn();
      const prevRun = activeRunPromise;

      const execute = async () => {
        try {
          await prevRun;
        } catch (_err) {
          // 忽略上一轮异常
        }

        if (mySeq !== activeRunSeq) {
          return { action: 'cancelled', sessionKey };
        }
        if (handledSessions.has(sessionKey)) {
          return { action: 'already_handled', sessionKey };
        }

        inFlightKey = sessionKey;
        isSwitchingInternally = true;
        try {
          const settings = await config.loadSettings();
          if (mySeq !== activeRunSeq) {
            return { action: 'cancelled', sessionKey };
          }

          const result = await adapter.apply(settings, {
            loc,
            doc,
            isCancelled: () => mySeq !== activeRunSeq,
            hasUserInteracted: () => lastUserInteractionAt > runStartedAt,
          });

          // 被取消、非 AI 模式、或「全部」页 `+` 尚未因聚焦出现时，不标记已处理，待真正就绪后再执行一次
          const keepPending =
            !result ||
            result.status === 'cancelled' ||
            result.reason === 'not_ai_mode' ||
            result.reason === 'plus_button_not_visible_yet';

          if (!keepPending) {
            handledSessions.add(sessionKey);
          }

          // 新会话切换成功后，记录期望模型与思考等级作为该会话的防繁忙降级基线
          if (
            adapter.siteKey === 'gemini' &&
            result &&
            (result.status === 'switched' || result.status === 'already_matched')
          ) {
            const liveState = readLiveGeminiState(doc);
            const fallbackModel =
              typeof config.normalizeTargetModel === 'function'
                ? config.normalizeTargetModel(settings.targetModel)
                : settings.targetModel;
            const fallbackLevel =
              result.thinkingSupported === false
                ? null
                : typeof config.normalizeThinkingLevel === 'function'
                  ? config.normalizeThinkingLevel(settings.geminiThinkingLevel)
                  : settings.geminiThinkingLevel;
            expectedGeminiState = liveState || {
              model: fallbackModel,
              thinkingLevel: fallbackLevel,
              raw: result.buttonText || fallbackModel,
            };
            routeSettlingUntil = 0;
          }

          return {
            action: result && result.status === 'cancelled' ? 'cancelled' : 'executed',
            sessionKey,
            result,
          };
        } catch (err) {
          if (mySeq === activeRunSeq) {
            handledSessions.add(sessionKey);
          }
          dom.log('error', adapter.siteKey, 'unexpected_error', {
            sessionKey,
            message: err && err.message ? err.message : String(err),
          });
          return { action: 'error', sessionKey, error: err };
        } finally {
          isSwitchingInternally = false;
          if (inFlightKey === sessionKey) {
            inFlightKey = null;
          }
        }
      };

      const currentPromise = execute();
      activeRunPromise = currentPromise.then(
        () => undefined,
        () => undefined
      );
      return currentPromise;
    }

    async function checkGeminiBusyFallback() {
      if (adapter.siteKey !== 'gemini') return { action: 'not_applicable' };
      if (isSwitchingInternally || inFlightKey) return { action: 'busy' };

      const loc = getLocation();
      const doc = getDocument();
      const route = describeCurrentRoute(loc, doc);
      if (!route) return { action: 'inactive' };

      // 用户正在操作菜单时不介入
      if (typeof adapter.getVisibleMenuPanels === 'function' && adapter.getVisibleMenuPanels(doc).length > 0) {
        return { action: 'menu_open' };
      }

      const liveState = readLiveGeminiState(doc);
      if (!liveState) return { action: 'no_button' };

      const now = nowFn();

      // 1) 若在用户刚点击过模型菜单的窗口内，视为用户手动改选，更新基线绝不抢回
      if (lastManualModelMenuAt > 0 && now - lastManualModelMenuAt <= manualMenuWindowMs) {
        expectedGeminiState = liveState;
        return { action: 'manual_updated', state: liveState };
      }

      // 2) 若旧会话尚在水合稳定窗口内，等待稳定后再锁定其原有模型与思考等级
      if (routeSettlingUntil > 0 && now < routeSettlingUntil) {
        return { action: 'settling' };
      }

      // 3) 首次在已稳定会话中采样到按钮状态，将其记录为基线（不主动修改旧会话）
      if (!expectedGeminiState) {
        expectedGeminiState = liveState;
        dom.log('info', adapter.siteKey, 'baseline_captured', {
          raw: liveState.raw,
          targetModel: liveState.model,
          thinkingLevel: liveState.thinkingLevel,
        });
        return { action: 'baseline_captured', state: liveState };
      }

      // 4) 当前模型与思考等级仍与原配置一致，无需操作
      if (isSameGeminiState(expectedGeminiState, liveState)) {
        return { action: 'matched' };
      }

      // 5) 检测到非手动的模型/思考等级回落（如 Neon 繁忙被谷歌自动切回 Hydrogen/自动），自动切回原配置
      if (recoveryBlockedUntilNextAction) {
        return { action: 'recovery_limit_reached' };
      }

      recentRecoveryTimes = recentRecoveryTimes.filter((ts) => now - ts < recoveryBurstWindowMs);
      if (recentRecoveryTimes.length >= MAX_RECOVERIES_IN_BURST) {
        dom.log('info', adapter.siteKey, 'busy_fallback_cooldown', {
          from: liveState.raw,
          targetModel: expectedGeminiState.model,
          thinkingLevel: expectedGeminiState.thinkingLevel,
        });
        return { action: 'recovery_limit_reached' };
      }

      const desired = Object.assign({}, expectedGeminiState);
      recentRecoveryTimes.push(now);

      const mySeq = ++activeRunSeq;
      const runStartedAt = nowFn();
      const prevRun = activeRunPromise;

      const executeRestore = async () => {
        try {
          await prevRun;
        } catch (_err) {
          // 忽略上一轮异常
        }
        if (mySeq !== activeRunSeq) return { action: 'cancelled' };

        const settings = await config.loadSettings();
        if (!settings.geminiEnabled) return { action: 'disabled' };
        if (mySeq !== activeRunSeq) return { action: 'cancelled' };

        // 再次确认用户未刚刚手动改选且按钮仍处于被降级状态
        if (lastManualModelMenuAt > 0 && nowFn() - lastManualModelMenuAt <= manualMenuWindowMs) {
          expectedGeminiState = readLiveGeminiState(doc) || expectedGeminiState;
          return { action: 'manual_updated' };
        }
        const recheck = readLiveGeminiState(doc);
        if (!recheck || isSameGeminiState(desired, recheck)) {
          return { action: 'matched' };
        }

        isSwitchingInternally = true;
        try {
          dom.log('info', adapter.siteKey, 'busy_fallback_detected', {
            from: recheck.raw,
            targetModel: desired.model,
            thinkingLevel: desired.thinkingLevel,
          });
          const result = await adapter.apply(
            {
              geminiEnabled: true,
              targetModel: desired.model,
              geminiThinkingLevel: desired.thinkingLevel || settings.geminiThinkingLevel,
              language: settings.language,
            },
            {
              loc,
              doc,
              skipThinkingLevel: !desired.thinkingLevel,
              reasonTag: 'busy_fallback_restored',
              postVerifyDelayMs: 1200,
              isCancelled: () => mySeq !== activeRunSeq,
              hasUserInteracted: () => lastManualModelMenuAt > runStartedAt,
            }
          );
          if (result && result.status === 'failed') {
            // 若原模型确实已被锁定/不可用，不再继续循环重试，直至发新消息或手动改选
            recoveryBlockedUntilNextAction = true;
          }
          return { action: 'restored', result, desired };
        } finally {
          isSwitchingInternally = false;
        }
      };

      const p = executeRestore();
      activeRunPromise = p.then(
        () => undefined,
        () => undefined
      );
      return p;
    }

    return {
      evaluate,
      checkGeminiBusyFallback,
      recordPromptSubmit,
      recordHistoryNavClick,
      recordUserInteraction,
      recordManualModelMenuAction,
      recordNewChatIntent,
      getExpectedGeminiState: () => (expectedGeminiState ? Object.assign({}, expectedGeminiState) : null),
      getHandledSessions: () => Array.from(handledSessions),
    };
  }

  function detectAdapter(loc) {
    if (GDM.geminiAdapter && GDM.geminiAdapter.isTargetHost(loc)) {
      return GDM.geminiAdapter;
    }
    if (GDM.googleAiModeAdapter && GDM.googleAiModeAdapter.isTargetHost(loc)) {
      return GDM.googleAiModeAdapter;
    }
    return null;
  }

  function bootstrap() {
    if (typeof window === 'undefined' || typeof document === 'undefined' || typeof location === 'undefined') {
      return;
    }

    // 避免同一上下文重复初始化
    if (window.__GDM_INITIALIZED__) return;

    const adapter = detectAdapter(location);
    if (!adapter) return;
    window.__GDM_INITIALIZED__ = true;

    const controller = createSessionController({
      adapter,
      config: GDM.config,
      dom: GDM.dom,
    });

    let debounceTimer = null;
    let fallbackCheckTimer = null;
    let routeObserver = null;
    let lastObservedHref = location.href;
    let lastGoogleAiActive =
      adapter.siteKey === 'googleAiMode' ? adapter.isActivePage(location, document) : true;

    function isContextAlive() {
      if (GDM.dom && typeof GDM.dom.isExtensionContextValid === 'function') {
        if (!GDM.dom.isExtensionContextValid()) {
          if (routeObserver) {
            routeObserver.disconnect();
            routeObserver = null;
          }
          if (debounceTimer) {
            clearTimeout(debounceTimer);
            debounceTimer = null;
          }
          if (fallbackCheckTimer) {
            clearTimeout(fallbackCheckTimer);
            fallbackCheckTimer = null;
          }
          return false;
        }
      }
      return true;
    }

    function scheduleEvaluate(delayMs) {
      if (!isContextAlive()) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (!isContextAlive()) return;
        controller.evaluate();
      }, delayMs);
    }

    function scheduleFallbackCheck(delayMs, forceReschedule) {
      if (adapter.siteKey !== 'gemini' || !isContextAlive()) return;
      // 采用节流而非防抖：若已有短周期检测排队则不反复重置，防止流式输出或页面动画导致检测被无限饿死
      if (fallbackCheckTimer) {
        if (!forceReschedule) return;
        clearTimeout(fallbackCheckTimer);
      }
      fallbackCheckTimer = setTimeout(() => {
        fallbackCheckTimer = null;
        if (!isContextAlive()) return;
        controller.checkGeminiBusyFallback();
      }, delayMs);
    }

    function isInsideGeminiModelControls(target) {
      if (!target || target.nodeType !== 1 || typeof target.closest !== 'function') return false;
      if (
        target.closest(
          '.cdk-overlay-container, [role="menu"], .mat-mdc-menu-panel, bard-mode-switcher, [data-test-id="bard-mode-menu-button"]'
        )
      ) {
        return true;
      }
      const pair =
        typeof adapter.findReadyComposerAndModelButton === 'function'
          ? adapter.findReadyComposerAndModelButton(document)
          : null;
      if (pair && pair.modelBtn && (pair.modelBtn === target || pair.modelBtn.contains(target))) {
        return true;
      }
      return false;
    }

    const routeDelayMs = adapter.siteKey === 'gemini' ? 420 : 220;

    // 监听真实用户交互（isTrusted !== false），精确区分“用户手动改选模型”与“谷歌繁忙自动降级”
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (event.isTrusted === false) return;
        controller.recordUserInteraction();
        if (adapter.siteKey === 'gemini' && isInsideGeminiModelControls(event.target)) {
          controller.recordManualModelMenuAction();
        }
      },
      true
    );

    // Google 搜索结果「全部」页聚焦搜索栏后 `+` 按钮会动态显现，监听 focusin 及时无感选中目标模型
    if (adapter.siteKey === 'googleAiMode') {
      document.addEventListener(
        'focusin',
        (event) => {
          if (event.isTrusted === false) return;
          const target = event.target;
          if (!target || target.nodeType !== 1) return;
          const tag = (target.tagName || '').toLowerCase();
          if (
            tag === 'textarea' ||
            tag === 'input' ||
            target.isContentEditable ||
            target.getAttribute('role') === 'combobox' ||
            target.getAttribute('role') === 'textbox'
          ) {
            scheduleEvaluate(80);
          }
        },
        true
      );
    }

    // 监听用户提交消息、点击历史会话或点击“新建对话”，准确区分同会话升格与新会话切换
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.isTrusted === false) return;
        controller.recordUserInteraction();
        if (adapter.siteKey === 'gemini' && isInsideGeminiModelControls(event.target)) {
          controller.recordManualModelMenuAction();
        }
        if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
        const target = event.target;
        if (!target || target.nodeType !== 1) return;
        const tag = (target.tagName || '').toLowerCase();
        if (tag === 'textarea' || target.isContentEditable || target.getAttribute('role') === 'textbox') {
          controller.recordPromptSubmit();
        }
      },
      true
    );

    document.addEventListener(
      'click',
      (event) => {
        if (event.isTrusted === false) return;
        const target = event.target;
        if (!target || typeof target.closest !== 'function') return;

        const interactive = target.closest('button, a, [role="button"], [role="link"], [role="tab"]');
        if (!interactive) return;

        const label = GDM.dom.normalizeText(
          (interactive.getAttribute('aria-label') || '') + ' ' + GDM.dom.getCleanText(interactive)
        );

        if (NEW_CHAT_RE.test(label) || NEW_CHAT_RE.test(GDM.dom.getCleanText(interactive))) {
          controller.recordNewChatIntent();
          scheduleEvaluate(routeDelayMs);
          return;
        }

        if (
          interactive.getAttribute('type') === 'submit' ||
          SEND_BTN_RE.test(interactive.getAttribute('aria-label') || '')
        ) {
          controller.recordPromptSubmit();
          return;
        }

        const isNavHistory =
          Boolean(interactive.closest('nav, aside, [role="navigation"], [role="tablist"]')) ||
          interactive.getAttribute('role') === 'tab' ||
          (interactive.tagName === 'A' &&
            /\/app\/|udm=50|\/aimode|\/search/i.test(interactive.getAttribute('href') || ''));

        if (isNavHistory) {
          controller.recordHistoryNavClick();
        }
      },
      true
    );

    // SPA 路由监听：优先使用原生 Navigation API（隔离世界可见，零主世界注入），并配合 popstate/MutationObserver
    if (window.navigation && typeof window.navigation.addEventListener === 'function') {
      const onNavigate = () => {
        lastObservedHref = location.href;
        scheduleEvaluate(routeDelayMs);
        if (adapter.siteKey === 'gemini') {
          scheduleFallbackCheck(OLD_CHAT_SETTLE_MS + 250, true);
        }
      };
      window.navigation.addEventListener('navigatesuccess', onNavigate);
      window.navigation.addEventListener('currententrychange', onNavigate);
    }

    window.addEventListener('popstate', () => {
      controller.recordHistoryNavClick();
      lastObservedHref = location.href;
      scheduleEvaluate(routeDelayMs);
      if (adapter.siteKey === 'gemini') {
        scheduleFallbackCheck(OLD_CHAT_SETTLE_MS + 250, true);
      }
    });
    window.addEventListener('hashchange', () => {
      lastObservedHref = location.href;
      scheduleEvaluate(routeDelayMs);
    });

    if (typeof MutationObserver === 'function' && document.documentElement) {
      let mutationCheckTimer = null;
      routeObserver = new MutationObserver(() => {
        if (!isContextAlive() || mutationCheckTimer) return;
        mutationCheckTimer = setTimeout(() => {
          mutationCheckTimer = null;
          if (!isContextAlive()) return;
          const hrefChanged = location.href !== lastObservedHref;
          const aiActiveNow =
            adapter.siteKey === 'googleAiMode' ? adapter.isActivePage(location, document) : true;
          const aiActivated = aiActiveNow && !lastGoogleAiActive;

          if (hrefChanged || aiActivated) {
            lastObservedHref = location.href;
            lastGoogleAiActive = aiActiveNow;
            scheduleEvaluate(routeDelayMs);
            if (adapter.siteKey === 'gemini') {
              // SPA 切换到旧会话后待水合稳定再采样其原有模型与思考等级
              scheduleFallbackCheck(OLD_CHAT_SETTLE_MS + 250, true);
            }
          } else {
            lastGoogleAiActive = aiActiveNow;
            if (adapter.siteKey === 'gemini') {
              scheduleFallbackCheck(320, false);
            }
          }
        }, 180);
      });
      // 同时监听 characterData，确保 Angular 就地修改按钮文本节点时也能立即捕获
      routeObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    // 首次加载触发
    scheduleEvaluate(250);
    if (adapter.siteKey === 'gemini') {
      scheduleFallbackCheck(600, false);
    }
  }

  const api = {
    describeGeminiRoute,
    describeGoogleAiModeRoute,
    createSessionController,
    bootstrap,
  };

  GDM.content = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    bootstrap();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
