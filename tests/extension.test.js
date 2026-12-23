'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 轻量内存 DOM 桩，用于零依赖验证核心适配器与调度状态机
class MockElement {
  constructor(tagName, opts = {}) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.attrs = Object.assign({}, opts.attrs || {});
    this.className = opts.className || '';
    this.hidden = Boolean(opts.hidden);
    this.disabled = Boolean(opts.disabled);
    this.isConnected = opts.isConnected !== false;
    this.style = Object.assign({}, opts.style || {});
    this.rect = opts.rect || { left: 100, top: 100, right: 160, bottom: 132, width: 60, height: 32 };
    this.children = [];
    this.parentElement = null;
    this._text = opts.text || '';
    this.onClick = opts.onClick || null;
    this.onHover = opts.onHover || null;
    this.onEscape = opts.onEscape || null;
    this.clickedCount = 0;
    this.focused = false;
  }

  appendChild(child) {
    child.parentElement = this;
    child.isConnected = this.isConnected;
    this.children.push(child);
    return child;
  }

  get textContent() {
    if (this.children.length === 0) return this._text;
    const parts = [];
    if (this._text) parts.push(this._text);
    for (const c of this.children) {
      parts.push(c.textContent);
    }
    return parts.join('\n');
  }

  get innerText() {
    return this.textContent;
  }

  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }

  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }

  hasAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name);
  }

  getBoundingClientRect() {
    if (this.hidden || this.style.display === 'none') {
      return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    }
    return this.rect;
  }

  contains(node) {
    if (node === this) return true;
    for (const c of this.children) {
      if (c.contains(node)) return true;
    }
    return false;
  }

  matches(selector) {
    return selector
      .split(',')
      .map((s) => s.trim())
      .some((part) => this._matchesSingle(part));
  }

  _matchesSingle(sel) {
    if (!sel) return false;
    // 支持基础标签、类名与属性选择器组合，覆盖适配器所用选择器
    const tokens = sel.match(/([a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\])/g);
    if (!tokens) return false;
    for (const tok of tokens) {
      if (tok.startsWith('.')) {
        const cls = tok.slice(1);
        if (!this.className.split(/\s+/).includes(cls)) return false;
      } else if (tok.startsWith('[')) {
        const inner = tok.slice(1, -1).trim();
        const eqIdx = inner.indexOf('=');
        if (eqIdx === -1) {
          if (!this.hasAttribute(inner)) return false;
        } else {
          let attrName = inner.slice(0, eqIdx).trim();
          let rawVal = inner.slice(eqIdx + 1).trim();
          const caseInsensitive = /\s+i$/i.test(rawVal);
          rawVal = rawVal.replace(/\s+i$/i, '').replace(/^["']|["']$/g, '');
          const isContains = attrName.endsWith('*');
          if (isContains) attrName = attrName.slice(0, -1);
          const actual = this.getAttribute(attrName);
          if (actual === null) return false;
          const a = caseInsensitive ? actual.toLowerCase() : actual;
          const b = caseInsensitive ? rawVal.toLowerCase() : rawVal;
          if (isContains ? !a.includes(b) : a !== b) return false;
        }
      } else {
        if (this.tagName.toLowerCase() !== tok.toLowerCase()) return false;
      }
    }
    return true;
  }

  querySelectorAll(selector) {
    const results = [];
    const parts = selector.split(',').map((s) => s.trim());
    const walk = (node) => {
      for (const child of node.children) {
        for (const p of parts) {
          const segments = p.split(/\s+/);
          if (segments.length === 1) {
            if (child._matchesSingle(segments[0])) {
              results.push(child);
              break;
            }
          } else if (segments.length === 2) {
            if (child._matchesSingle(segments[1]) && this._hasAncestorMatching(child, segments[0])) {
              results.push(child);
              break;
            }
          }
        }
        walk(child);
      }
    };
    walk(this);
    return results;
  }

  _hasAncestorMatching(node, sel) {
    let cur = node.parentElement;
    while (cur) {
      if (cur._matchesSingle(sel)) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  getElementById(id) {
    return this.querySelector(`[id="${id}"]`);
  }

  click() {
    this.clickedCount += 1;
    if (typeof this.onClick === 'function') this.onClick(this);
  }

  dispatchEvent(ev) {
    if (!ev) return true;
    if ((ev.type === 'mouseenter' || ev.type === 'pointerenter') && typeof this.onHover === 'function') {
      this.onHover(this);
    }
    if (ev.type === 'keydown' && ev.key === 'Escape' && typeof this.onEscape === 'function') {
      this.onEscape(this);
    }
    return true;
  }

  focus() {
    this.focused = true;
  }
}

// 注入测试用全局 MouseEvent / KeyboardEvent 与 chrome.storage 桩
global.MouseEvent = class MouseEvent {
  constructor(type, init = {}) {
    this.type = type;
    Object.assign(this, init);
  }
};
global.KeyboardEvent = class KeyboardEvent {
  constructor(type, init = {}) {
    this.type = type;
    Object.assign(this, init);
  }
};

function createMemoryChromeStorage() {
  const syncStore = {};
  const localStore = {};
  const makeArea = (store) => ({
    get(key, cb) {
      cb({ [key]: store[key] });
    },
    set(payload, cb) {
      Object.assign(store, payload);
      cb();
    },
  });
  return {
    syncStore,
    localStore,
    chrome: {
      runtime: { id: 'gdm-test-extension-id' },
      storage: {
        sync: makeArea(syncStore),
        local: makeArea(localStore),
      },
    },
  };
}

const i18n = require('../extension/shared/i18n.js');
const config = require('../extension/shared/config.js');
const dom = require('../extension/shared/dom-utils.js');
const toast = require('../extension/shared/toast.js');
const geminiAdapter = require('../extension/adapters/gemini.js');
const googleAiModeAdapter = require('../extension/adapters/google-ai-mode.js');
const content = require('../extension/content.js');

test('manifest.json 结构、0.1.0 版本号、双语 _locales 与脚本路径完整有效', () => {
  const extDir = path.resolve(__dirname, '../extension');
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '0.1.0');
  assert.equal(manifest.default_locale, 'en');
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.equal(manifest.action.default_popup, 'popup/popup.html');
  assert.equal(manifest.options_ui.page, 'popup/popup.html');
  assert.equal(fs.existsSync(path.join(extDir, manifest.action.default_popup)), true);
  for (const locale of ['en', 'zh_CN']) {
    const msgPath = path.join(extDir, '_locales', locale, 'messages.json');
    assert.equal(fs.existsSync(msgPath), true, `缺少语言包: ${locale}`);
    const messages = JSON.parse(fs.readFileSync(msgPath, 'utf8'));
    assert.ok(messages.extName && messages.extName.message);
    assert.ok(messages.extDescription && messages.extDescription.message);
    assert.ok(messages.actionTitle && messages.actionTitle.message);
  }
  for (const iconPath of Object.values(manifest.icons || {})) {
    assert.equal(fs.existsSync(path.join(extDir, iconPath)), true, `缺少图标文件: ${iconPath}`);
  }
  for (const scriptPath of manifest.content_scripts[0].js) {
    assert.equal(fs.existsSync(path.join(extDir, scriptPath)), true, `缺少脚本文件: ${scriptPath}`);
  }
});

test('i18n.js 中英文双语词条与占位符替换正确', () => {
  assert.equal(i18n.t('errModelNotFound', { model: 'Neon' }, 'zh_CN'), '未找到目标模型：Neon');
  assert.equal(i18n.t('errModelNotFound', { model: 'Neon' }, 'en'), 'Target model not found: Neon');
  assert.equal(i18n.getThinkingLevelDisplay('medium', 'zh_CN'), '中');
  assert.equal(i18n.getThinkingLevelDisplay('medium', 'en'), 'Medium');
  assert.equal(i18n.resolveLocale('en'), 'en');
  assert.equal(i18n.resolveLocale('zh_CN'), 'zh_CN');
});

test('config.js 配置归一化、存储与扫描模型合并去重', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  const initial = await config.loadSettings();
  assert.deepEqual(initial, {
    geminiEnabled: true,
    googleAiModeEnabled: true,
    targetModel: 'Neon',
    geminiThinkingLevel: 'medium',
    language: 'auto',
  });

  const saved = await config.saveSettings({
    targetModel: '  Helium  ',
    geminiThinkingLevel: '高',
    googleAiModeEnabled: false,
  });
  assert.equal(saved.targetModel, 'Helium');
  assert.equal(saved.geminiThinkingLevel, 'high');
  assert.equal(saved.googleAiModeEnabled, false);

  await config.saveScannedModels('gemini', ['自动', 'Hydrogen', 'Neon', 'Carbon']);
  await config.saveScannedModels('googleAiMode', ['Hydrogen', 'Helium', 'neon']);
  const scanned = await config.loadScannedModels();
  assert.deepEqual(scanned.gemini.models, ['自动', 'Hydrogen', 'Neon', 'Carbon']);
  assert.deepEqual(scanned.googleAiMode.models, ['Hydrogen', 'Helium', 'neon']);

  // 按 updatedAt 降序合并去重（最新扫描站点优先）
  const merged = config.getMergedScannedModels({
    gemini: { models: ['自动', 'Hydrogen', 'Neon', 'Carbon'], updatedAt: 1000 },
    googleAiMode: { models: ['Hydrogen', 'Helium', 'neon'], updatedAt: 2000 },
  });
  assert.deepEqual(merged, ['Hydrogen', 'Helium', 'neon', '自动', 'Carbon']);
});

test('dom-utils.js 模型匹配、防副标题误匹配与锁定态检测', () => {
  // 精确行匹配优先于词边界匹配，且避免前缀误匹配
  assert.equal(dom.scoreModelMatch('Neon', 'Neon'), 3);
  assert.equal(dom.scoreModelMatch('更深入的分析\nNeon', 'Neon'), 2);
  assert.equal(dom.scoreModelMatch('日常帮助\n4 Hydrogen', 'Hydrogen'), 1);
  assert.equal(dom.scoreModelMatch('Neonatal', 'Neon'), 0);

  // 思考等级匹配：确保“中”匹配“中”，不误匹配“低 / 深度适中”
  assert.equal(dom.scoreLabelMatch('中\n深度适中', ['中', 'medium']), 3);
  assert.equal(dom.scoreLabelMatch('低\n深度适中', ['中', 'medium']), 0);

  // 锁定态检测（带 lock 图标应识别为锁定，但普通含 https 链接文本不应误判）
  const lockedItem = new MockElement('button', { text: '代码和复杂工作\nCarbon' });
  lockedItem.appendChild(new MockElement('mat-icon', { text: 'lock' }));
  assert.equal(dom.isElementDisabledOrLocked(lockedItem), true);

  const normalLinkItem = new MockElement('button', {
    text: 'Neon',
    attrs: { 'aria-label': 'https://gemini.google.com' },
  });
  assert.equal(dom.isElementDisabledOrLocked(normalLinkItem), false);
});

test('geminiAdapter 自动切换模型 Neon + 思考等级 中，并扫描记录可用模型', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  const toastMessages = [];
  const origShowToast = toast.showToast;
  toast.showToast = (msg) => toastMessages.push(msg);

  try {
    const doc = new MockElement('html');
    const body = doc.appendChild(new MockElement('body'));
    const composer = body.appendChild(new MockElement('div', { className: 'input-area-container' }));
    const richTextarea = composer.appendChild(new MockElement('rich-textarea'));
    const input = richTextarea.appendChild(
      new MockElement('div', { attrs: { contenteditable: 'true', role: 'textbox' } })
    );

    let currentModel = 'Hydrogen';
    let currentThinking = '低';

    const mainMenu = new MockElement('div', {
      attrs: { role: 'menu' },
      className: 'mat-mdc-menu-panel',
      hidden: true,
    });
    const subMenu = new MockElement('div', {
      attrs: { role: 'menu' },
      className: 'mat-mdc-menu-panel',
      hidden: true,
    });

    const closeMenus = () => {
      mainMenu.hidden = true;
      subMenu.hidden = true;
    };
    mainMenu.onEscape = closeMenus;
    subMenu.onEscape = closeMenus;

    const modelBtn = composer.appendChild(
      new MockElement('button', {
        text: 'Hydrogen ^',
        attrs: { 'aria-haspopup': 'menu' },
        rect: { left: 400, top: 500, right: 490, bottom: 536, width: 90, height: 36 },
        onClick: () => {
          mainMenu.hidden = !mainMenu.hidden;
        },
      })
    );
    composer.appendChild(
      new MockElement('button', {
        attrs: { 'aria-label': '使用麦克风' },
        rect: { left: 500, top: 500, right: 536, bottom: 536, width: 36, height: 36 },
      })
    );

    const makeModelOption = (title, subtitle, locked = false) => {
      const btn = new MockElement('button', {
        attrs: { role: 'menuitem', 'aria-checked': subtitle.includes(currentModel) ? 'true' : 'false' },
        text: `${title}\n${subtitle}`,
        onClick: () => {
          if (locked) return;
          currentModel = subtitle.replace(/^\d+\s+/, '');
          modelBtn._text = `${currentModel} ^`;
          mainMenu.hidden = true;
        },
      });
      if (locked) btn.appendChild(new MockElement('mat-icon', { text: 'lock' }));
      return btn;
    };

    mainMenu.appendChild(makeModelOption('自动', '根据需求调整回答'));
    mainMenu.appendChild(makeModelOption('日常帮助', '4 Hydrogen'));
    mainMenu.appendChild(makeModelOption('更深入的分析', 'Neon'));
    mainMenu.appendChild(makeModelOption('代码和复杂工作', 'Carbon', true));
    mainMenu.appendChild(
      new MockElement('button', {
        attrs: { role: 'menuitem' },
        text: '思考等级 >',
        onHover: () => {
          subMenu.hidden = false;
        },
      })
    );

    const makeLevelOption = (label, subtitle) =>
      new MockElement('button', {
        attrs: { role: 'menuitemradio', 'aria-checked': label === currentThinking ? 'true' : 'false' },
        text: `${label}\n${subtitle}`,
        onClick: () => {
          currentThinking = label;
          closeMenus();
        },
      });

    subMenu.appendChild(makeLevelOption('低', '快速、高效'));
    subMenu.appendChild(makeLevelOption('中', '深度适中'));
    subMenu.appendChild(makeLevelOption('高', '超级详尽'));

    body.appendChild(mainMenu);
    body.appendChild(subMenu);

    const res = await geminiAdapter.apply(
      { geminiEnabled: true, targetModel: 'Neon', geminiThinkingLevel: 'medium' },
      { doc, waitTimeoutMs: 500, postVerifyDelayMs: 0 }
    );

    assert.equal(res.status, 'switched');
    assert.equal(currentModel, 'Neon');
    assert.equal(currentThinking, '中');
    assert.equal(mainMenu.hidden, true);
    assert.equal(subMenu.hidden, true);
    assert.equal(input.focused, true);
    assert.equal(toastMessages.length, 0);
    assert.deepEqual(res.scannedModels, ['自动', 'Hydrogen', 'Neon', 'Carbon']);

    // 验证锁定模型（Carbon）正确收起菜单并弹出 Toast 提示
    const lockedRes = await geminiAdapter.apply(
      { geminiEnabled: true, targetModel: 'Carbon', geminiThinkingLevel: 'medium' },
      { doc, waitTimeoutMs: 500, postVerifyDelayMs: 0 }
    );
    assert.equal(lockedRes.status, 'failed');
    assert.equal(lockedRes.reason, 'model_locked');
    assert.equal(mainMenu.hidden, true);
    assert.equal(toastMessages.length, 1);
    assert.match(toastMessages[0], /Carbon/);

    // 验证当模型与思考等级均已符合时，不重复点击并返回 already_matched
    const neonItem = mainMenu.children[2];
    const mediumItem = subMenu.children[1];
    neonItem.setAttribute('aria-checked', 'true');
    mediumItem.setAttribute('aria-checked', 'true');
    const prevNeonClicks = neonItem.clickedCount;
    const prevMediumClicks = mediumItem.clickedCount;

    const alreadyRes = await geminiAdapter.apply(
      { geminiEnabled: true, targetModel: 'Neon', geminiThinkingLevel: 'medium' },
      { doc, waitTimeoutMs: 500, postVerifyDelayMs: 0 }
    );
    assert.equal(alreadyRes.status, 'already_matched');
    assert.equal(neonItem.clickedCount, prevNeonClicks);
    assert.equal(mediumItem.clickedCount, prevMediumClicks);
    assert.equal(mainMenu.hidden, true);
    assert.equal(subMenu.hidden, true);

    // 验证 mat-mdc-option-active 焦点类不会被误判为已选中
    const focusedUnchecked = new MockElement('button', {
      className: 'mat-mdc-menu-item mat-mdc-option-active',
      text: '低\n快速、高效',
    });
    assert.equal(dom.isElementSelected(focusedUnchecked), false);
  } finally {
    toast.showToast = origShowToast;
  }
});

test('googleAiModeAdapter 在非 AI 模式页面静默跳过，在 AI 模式自动切换至 Neon', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  const doc = new MockElement('html');
  const body = doc.appendChild(new MockElement('body'));

  // 普通 Google 搜索结果「全部」页未聚焦搜索框前无 `+` 按钮，应静默跳过并保持待触发状态
  const normalRes = await googleAiModeAdapter.apply(
    { googleAiModeEnabled: true, targetModel: 'Neon' },
    {
      doc,
      loc: { hostname: 'www.google.com', pathname: '/search', search: '?q=hello' },
      waitTimeoutMs: 120,
    }
  );
  assert.equal(normalRes.status, 'skipped');
  assert.equal(normalRes.reason, 'plus_button_not_visible_yet');

  // 构造 AI 模式输入框与 `+` 菜单
  const composer = body.appendChild(new MockElement('div', { className: 'ai-composer' }));
  const textarea = composer.appendChild(
    new MockElement('textarea', {
      rect: { left: 200, top: 400, right: 800, bottom: 460, width: 600, height: 60 },
    })
  );

  let selectedModel = 'Hydrogen';
  const plusMenu = new MockElement('div', { attrs: { role: 'menu' }, hidden: true });
  plusMenu.onEscape = () => {
    plusMenu.hidden = true;
  };

  composer.appendChild(
    new MockElement('button', {
      text: '+',
      attrs: { 'aria-label': '添加更多选项', 'aria-haspopup': 'menu' },
      rect: { left: 210, top: 470, right: 246, bottom: 506, width: 36, height: 36 },
      onClick: () => {
        plusMenu.hidden = !plusMenu.hidden;
      },
    })
  );

  const nonModelLabels = ['添加图片', '添加文件', '从云端硬盘添加', '生成图片', 'Canvas'];
  for (const label of nonModelLabels) {
    plusMenu.appendChild(new MockElement('button', { attrs: { role: 'menuitem' }, text: label }));
  }

  for (const modelName of ['Hydrogen', 'Helium', 'Neon', 'Carbon']) {
    plusMenu.appendChild(
      new MockElement('button', {
        attrs: {
          role: 'menuitemradio',
          'aria-checked': modelName === selectedModel ? 'true' : 'false',
        },
        text: modelName,
        onClick: () => {
          selectedModel = modelName;
          plusMenu.hidden = true;
        },
      })
    );
  }
  body.appendChild(plusMenu);

  const aiRes = await googleAiModeAdapter.apply(
    { googleAiModeEnabled: true, targetModel: 'Neon' },
    {
      doc,
      loc: { hostname: 'www.google.com', pathname: '/search', search: '?q=test&udm=50' },
      waitTimeoutMs: 400,
    }
  );
  assert.equal(aiRes.status, 'switched');
  assert.equal(selectedModel, 'Neon');
  assert.equal(plusMenu.hidden, true);
  assert.equal(textarea.focused, true);
  assert.deepEqual(aiRes.scannedModels, ['Hydrogen', 'Helium', 'Neon', 'Carbon']);

  // 验证填写不存在的模型名时正确关闭菜单并弹出 Toast 提示
  const toastMessages = [];
  const origShowToast = toast.showToast;
  toast.showToast = (msg) => toastMessages.push(msg);
  try {
    const missingRes = await googleAiModeAdapter.apply(
      { googleAiModeEnabled: true, targetModel: 'UnknownModelX' },
      {
        doc,
        loc: { hostname: 'www.google.com', pathname: '/search', search: '?q=test&udm=50' },
        waitTimeoutMs: 400,
      }
    );
    assert.equal(missingRes.status, 'failed');
    assert.equal(missingRes.reason, 'model_not_found');
    assert.equal(plusMenu.hidden, true);
    assert.equal(toastMessages.length, 1);
    assert.match(toastMessages[0], /UnknownModelX/);
  } finally {
    toast.showToast = origShowToast;
  }
});

test('dom-utils.js withStealthMenus 切换期间注入隐身类并在结束或异常时完整清理', async () => {
  const classes = new Set();
  const appendedStyles = [];
  const fakeDoc = {
    documentElement: {
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
      },
      appendChild: (node) => appendedStyles.push(node),
    },
    head: {
      appendChild: (node) => appendedStyles.push(node),
    },
    getElementById: () => null,
    createElement: (tag) => ({
      tagName: tag.toUpperCase(),
      id: '',
      textContent: '',
      removed: false,
      remove() {
        this.removed = true;
      },
    }),
  };

  let activeInside = false;
  await dom.withStealthMenus(fakeDoc, async () => {
    activeInside = classes.has('gdm-stealth-switching');
  });
  assert.equal(activeInside, true);
  assert.equal(classes.has('gdm-stealth-switching'), false);
  assert.equal(appendedStyles[0].removed, true);

  // 异常场景同样保证彻底清理，不残留隐藏样式
  await assert.rejects(
    () =>
      dom.withStealthMenus(fakeDoc, async () => {
        assert.equal(classes.has('gdm-stealth-switching'), true);
        throw new Error('simulated');
      }),
    /simulated/
  );
  assert.equal(classes.has('gdm-stealth-switching'), false);
});

test('googleAiModeAdapter 在 Google 首页（如 google.com/?authuser=0）自动选中 Neon 且无 + 按钮时静默跳过', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  // 场景 A：无 `+` 按钮的普通 Google 首页 -> 静默跳过不弹 Toast
  const emptyDoc = new MockElement('html');
  emptyDoc.appendChild(new MockElement('body'));
  const skipRes = await googleAiModeAdapter.apply(
    { googleAiModeEnabled: true, targetModel: 'Neon' },
    {
      doc: emptyDoc,
      loc: { hostname: 'www.google.com', pathname: '/', search: '?authuser=0' },
      waitTimeoutMs: 120,
    }
  );
  assert.equal(skipRes.status, 'skipped');
  assert.equal(skipRes.reason, 'plus_button_not_visible_yet');

  // 场景 B：带左侧 `+` 按钮和右侧 `AI 模式` 按钮的 Google 首页（复刻用户截图）
  const doc = new MockElement('html');
  const body = doc.appendChild(new MockElement('body'));
  const searchBar = body.appendChild(new MockElement('div', { className: 'search-bar' }));
  const searchInput = searchBar.appendChild(
    new MockElement('textarea', {
      attrs: { name: 'q', role: 'combobox' },
      rect: { left: 420, top: 360, right: 820, bottom: 400, width: 400, height: 40 },
    })
  );

  let selectedModel = null;
  const plusMenu = new MockElement('div', { attrs: { role: 'menu' }, hidden: true });
  plusMenu.onEscape = () => {
    plusMenu.hidden = true;
  };

  // 左侧 `+` 按钮（不带文字，仅含 SVG 图标与位于输入框左侧边缘的圆形几何特征）
  const plusBtn = searchBar.appendChild(
    new MockElement('button', {
      attrs: { 'aria-label': '添加更多内容' },
      rect: { left: 376, top: 362, right: 412, bottom: 398, width: 36, height: 36 },
      onClick: () => {
        plusMenu.hidden = !plusMenu.hidden;
      },
    })
  );
  plusBtn.appendChild(new MockElement('svg'));

  // 右侧 `AI 模式` 按钮，必须被排除不能误点
  searchBar.appendChild(
    new MockElement('button', {
      text: 'AI 模式',
      attrs: { 'aria-label': 'AI 模式' },
      rect: { left: 860, top: 362, right: 940, bottom: 398, width: 80, height: 36 },
    })
  );

  for (const label of ['添加图片', '添加文件', '从云端硬盘添加', '生成图片', 'Canvas']) {
    plusMenu.appendChild(new MockElement('div', { attrs: { role: 'menuitem' }, text: label }));
  }
  for (const modelName of ['Hydrogen', 'Helium', 'Neon', 'Carbon']) {
    plusMenu.appendChild(
      new MockElement('div', {
        attrs: { role: 'menuitem' },
        text: modelName,
        onClick: () => {
          selectedModel = modelName;
          plusMenu.hidden = true;
        },
      })
    );
  }
  body.appendChild(plusMenu);

  const res = await googleAiModeAdapter.apply(
    { googleAiModeEnabled: true, targetModel: 'Neon' },
    {
      doc,
      loc: { hostname: 'www.google.com', pathname: '/', search: '?authuser=0' },
      waitTimeoutMs: 300,
    }
  );
  assert.equal(res.status, 'switched');
  assert.equal(selectedModel, 'Neon');
  assert.equal(plusMenu.hidden, true);
  assert.equal(searchInput.focused, true);
  assert.deepEqual(res.scannedModels, ['Hydrogen', 'Helium', 'Neon', 'Carbon']);
});

test('googleAiModeAdapter 搜索结果「全部」页聚焦出现 + 且存在联想词 listbox 时仍正确选中 Neon', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  const doc = new MockElement('html');
  const body = doc.appendChild(new MockElement('body'));
  const searchBar = body.appendChild(new MockElement('div', { className: 'search-bar' }));
  const input = searchBar.appendChild(
    new MockElement('textarea', {
      text: 'example query',
      attrs: { name: 'q', role: 'combobox' },
      rect: { left: 160, top: 24, right: 780, bottom: 64, width: 620, height: 40 },
    })
  );

  // 搜索框聚焦后 Google 自动弹出的搜索联想词列表（role="listbox"），不得被误判为已打开的 `+` 菜单
  const autocomplete = searchBar.appendChild(new MockElement('ul', { attrs: { role: 'listbox' } }));
  autocomplete.appendChild(new MockElement('li', { attrs: { role: 'option' }, text: 'english' }));
  autocomplete.appendChild(new MockElement('li', { attrs: { role: 'option' }, text: 'translate' }));

  let selectedModel = null;
  const plusMenu = new MockElement('div', { attrs: { role: 'menu' }, hidden: true });
  plusMenu.onEscape = () => {
    plusMenu.hidden = true;
  };
  for (const label of ['添加图片', '添加文件', '从云端硬盘添加', '生成图片', 'Canvas']) {
    plusMenu.appendChild(new MockElement('div', { attrs: { role: 'menuitem' }, text: label }));
  }
  for (const m of ['Hydrogen', 'Helium', 'Neon', 'Carbon']) {
    plusMenu.appendChild(
      new MockElement('div', {
        attrs: { role: 'menuitem' },
        text: m,
        onClick: () => {
          selectedModel = m;
          plusMenu.hidden = true;
        },
      })
    );
  }
  body.appendChild(plusMenu);

  // 初始未聚焦：`+` 按钮隐藏，通过 controller 评估后不标记已处理
  const plusBtn = searchBar.appendChild(
    new MockElement('button', {
      text: '+',
      attrs: { 'aria-label': '添加更多选项' },
      rect: { left: 112, top: 26, right: 148, bottom: 62, width: 36, height: 36 },
      hidden: true,
      onClick: () => {
        plusMenu.hidden = !plusMenu.hidden;
      },
    })
  );

  const loc = { hostname: 'www.google.com', pathname: '/search', search: '?q=example+query' };
  const ctrl = content.createSessionController({
    adapter: googleAiModeAdapter,
    config: { loadSettings: async () => config.DEFAULT_SETTINGS },
    dom,
    getLocation: () => loc,
    getDocument: () => doc,
  });

  const beforeFocus = await ctrl.evaluate();
  assert.equal(beforeFocus.result.reason, 'plus_button_not_visible_yet');
  assert.equal(ctrl.getHandledSessions().length, 0);

  // 用户点击聚焦搜索框后 `+` 按钮显现 -> 再次评估即刻选中 Neon 并标记该页已处理
  plusBtn.hidden = false;
  const afterFocus = await ctrl.evaluate();
  assert.equal(afterFocus.result.status, 'switched');
  assert.equal(selectedModel, 'Neon');
  assert.equal(plusMenu.hidden, true);
  assert.equal(input.focused, true);
  assert.equal(ctrl.getHandledSessions().length, 1);
});

test('content.js 频繁快速切换会话时串行取消旧任务，严禁并发冲突', async () => {
  const events = [];
  let releaseFirst = null;

  const slowAdapter = {
    siteKey: 'gemini',
    isTargetHost: () => true,
    isActivePage: () => true,
    apply: async (_settings, opts) => {
      const chatPath = opts.loc.pathname;
      events.push(`start:${chatPath}`);
      if (chatPath === '/app') {
        await new Promise((resolve) => {
          releaseFirst = resolve;
        });
        if (opts.isCancelled()) {
          events.push(`cancelled:${chatPath}`);
          return { status: 'cancelled' };
        }
      }
      events.push(`done:${chatPath}`);
      return { status: 'switched' };
    },
  };

  // 兼容：频繁切新会话（/app <-> /gem/custom）时串行取消旧任务，严禁并发冲突
  let currentLoc = { hostname: 'gemini.google.com', pathname: '/app', search: '' };
  const ctrl = content.createSessionController({
    adapter: slowAdapter,
    config: { loadSettings: async () => config.DEFAULT_SETTINGS },
    dom,
    getLocation: () => currentLoc,
    getDocument: () => null,
  });

  const p1 = ctrl.evaluate();
  await dom.sleep(10);

  // /app 尚未结束时迅速切至新 Gem 对话 /gem/mygem -> /app 必须先感知取消退出，/gem/mygem 才开始执行
  currentLoc = { hostname: 'gemini.google.com', pathname: '/gem/mygem', search: '' };
  const p2 = ctrl.evaluate();
  await dom.sleep(10);
  assert.deepEqual(events, ['start:/app']);

  releaseFirst();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.action, 'cancelled');
  assert.equal(r2.action, 'executed');
  assert.deepEqual(events, ['start:/app', 'cancelled:/app', 'start:/gem/mygem', 'done:/gem/mygem']);
  assert.equal(ctrl.getHandledSessions().length, 1);
  assert.match(ctrl.getHandledSessions()[0], /^gemini:new:\/gem\/mygem#/);
});

test('geminiAdapter 跳过 /u/0/agent 且严禁误点侧边栏含“模型”字样的更多选项按钮', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  const doc = new MockElement('html');
  const body = doc.appendChild(new MockElement('body'));

  // 侧边栏存在标题含“模型”的示例会话“更多选项”按钮，必须排除
  const aside = body.appendChild(new MockElement('aside'));
  const sidebarMoreBtn = aside.appendChild(
    new MockElement('button', {
      attrs: { 'aria-label': '“示例模型说明”的更多选项', 'aria-haspopup': 'menu' },
    })
  );

  // 主区仅有输入框、无模型切换按钮（如 Agent 页或按钮未加载态）
  const main = body.appendChild(new MockElement('main'));
  const composer = main.appendChild(new MockElement('div', { className: 'input-area-container' }));
  const rich = composer.appendChild(new MockElement('rich-textarea'));
  const input = rich.appendChild(
    new MockElement('div', { attrs: { contenteditable: 'true', role: 'textbox' } })
  );

  assert.equal(geminiAdapter.findModelButton(input, 'Neon', doc), null);
  assert.equal(sidebarMoreBtn.clickedCount, 0);

  // /u/0/agent 路由应直接跳过
  assert.equal(
    geminiAdapter.isActivePage({ hostname: 'gemini.google.com', pathname: '/u/0/agent', search: '' }),
    false
  );
  assert.equal(
    content.describeGeminiRoute({ hostname: 'gemini.google.com', pathname: '/u/0/agent', search: '' }),
    null
  );
});

test('geminiAdapter 识别按钮上的思考等级（Neon 高 -> Neon 中）并拦截后端异步回写回退', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  const doc = new MockElement('html');
  const body = doc.appendChild(new MockElement('body'));
  const composer = body.appendChild(new MockElement('div', { className: 'input-area-container' }));
  const rich = composer.appendChild(new MockElement('rich-textarea'));
  rich.appendChild(new MockElement('div', { attrs: { contenteditable: 'true', role: 'textbox' } }));

  let currentThinking = '中';
  const mainMenu = body.appendChild(
    new MockElement('div', { attrs: { role: 'menu' }, className: 'mat-mdc-menu-panel', hidden: true })
  );
  const subMenu = body.appendChild(
    new MockElement('div', { attrs: { role: 'menu' }, className: 'mat-mdc-menu-panel', hidden: true })
  );
  const closeMenus = () => {
    mainMenu.hidden = true;
    subMenu.hidden = true;
  };
  mainMenu.onEscape = closeMenus;
  subMenu.onEscape = closeMenus;

  const modelBtn = composer.appendChild(
    new MockElement('button', {
      text: 'Neon 中',
      attrs: { 'aria-haspopup': 'menu' },
      rect: { left: 400, top: 500, right: 490, bottom: 536, width: 90, height: 36 },
      onClick: () => {
        mainMenu.hidden = !mainMenu.hidden;
      },
    })
  );
  composer.appendChild(
    new MockElement('button', {
      attrs: { 'aria-label': '使用麦克风' },
      rect: { left: 500, top: 500, right: 536, bottom: 536, width: 36, height: 36 },
    })
  );

  const neonOpt = mainMenu.appendChild(
    new MockElement('button', {
      attrs: { role: 'menuitem', 'aria-checked': 'true' },
      text: '更深入的分析\nNeon',
      onClick: () => {
        mainMenu.hidden = true;
      },
    })
  );
  mainMenu.appendChild(
    new MockElement('button', {
      attrs: { role: 'menuitem' },
      text: '思考等级 >',
      onHover: () => {
        subMenu.hidden = false;
      },
    })
  );
  const mediumOpt = subMenu.appendChild(
    new MockElement('button', {
      attrs: { role: 'menuitemradio', 'aria-checked': 'true' },
      text: '中\n深度适中',
      onClick: () => {
        currentThinking = '中';
        modelBtn._text = 'Neon 中';
        mediumOpt.setAttribute('aria-checked', 'true');
        mainMenu.hidden = true;
        subMenu.hidden = true;
      },
    })
  );

  assert.equal(geminiAdapter.detectButtonThinkingLevel(modelBtn, dom), 'medium');
  // 实测回归：Gemini 相邻 span 拼接产生的无空格文案 "Neon高" / "Hydrogen高" / "Neon低" 必须准确拆分
  assert.deepEqual(
    geminiAdapter.parseModelButtonState(new MockElement('button', { text: 'Neon高' }), dom),
    { raw: 'Neon高', model: 'Neon', thinkingLevel: 'high' }
  );
  assert.deepEqual(
    geminiAdapter.parseModelButtonState(new MockElement('button', { text: 'Hydrogen高' }), dom),
    { raw: 'Hydrogen高', model: 'Hydrogen', thinkingLevel: 'high' }
  );
  assert.deepEqual(
    geminiAdapter.parseModelButtonState(new MockElement('button', { text: 'Neon中' }), dom),
    { raw: 'Neon中', model: 'Neon', thinkingLevel: 'medium' }
  );
  assert.deepEqual(
    geminiAdapter.parseModelButtonState(new MockElement('button', { text: '自动' }), dom),
    { raw: '自动', model: '自动', thinkingLevel: null }
  );

  // 模拟：初次判定 already_matched 后，150ms 时后端异步水合把按钮冲回“Neon 高”
  setTimeout(() => {
    currentThinking = '高';
    modelBtn._text = 'Neon 高';
    mediumOpt.setAttribute('aria-checked', 'false');
    neonOpt.setAttribute('aria-checked', 'true');
  }, 150);

  const res = await geminiAdapter.apply(
    { geminiEnabled: true, targetModel: 'Neon', geminiThinkingLevel: 'medium' },
    {
      doc,
      loc: { hostname: 'gemini.google.com', pathname: '/u/0/app/samplechat001', search: '' },
      waitTimeoutMs: 500,
      postVerifyDelayMs: 600,
    }
  );

  assert.equal(res.status, 'switched');
  assert.equal(currentThinking, '中');
  assert.equal(modelBtn._text, 'Neon 中');
});

test('geminiAdapter 在无「思考等级」入口的模式（如任务界面）仅切模型并静默收尾，绝不弹报错 Toast', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  const toastMessages = [];
  const origShowToast = toast.showToast;
  toast.showToast = (msg) => toastMessages.push(msg);

  try {
    const doc = new MockElement('html');
    const body = doc.appendChild(new MockElement('body'));
    const composer = body.appendChild(new MockElement('div', { className: 'input-area-container' }));
    const rich = composer.appendChild(new MockElement('rich-textarea'));
    rich.appendChild(new MockElement('div', { attrs: { contenteditable: 'true', role: 'textbox' } }));

    let currentModel = 'Hydrogen';
    const mainMenu = body.appendChild(
      new MockElement('div', { attrs: { role: 'menu' }, className: 'mat-mdc-menu-panel', hidden: true })
    );
    mainMenu.onEscape = () => {
      mainMenu.hidden = true;
    };

    const modelBtn = composer.appendChild(
      new MockElement('button', {
        text: 'Hydrogen',
        attrs: { 'aria-haspopup': 'menu' },
        rect: { left: 400, top: 500, right: 490, bottom: 536, width: 90, height: 36 },
        onClick: () => {
          mainMenu.hidden = !mainMenu.hidden;
        },
      })
    );
    composer.appendChild(
      new MockElement('button', {
        attrs: { 'aria-label': '使用麦克风' },
        rect: { left: 500, top: 500, right: 536, bottom: 536, width: 36, height: 36 },
      })
    );

    mainMenu.appendChild(
      new MockElement('button', {
        attrs: { role: 'menuitem', 'aria-checked': 'true' },
        text: '日常帮助\nHydrogen',
      })
    );
    mainMenu.appendChild(
      new MockElement('button', {
        attrs: { role: 'menuitem', 'aria-checked': 'false' },
        text: '更深入的分析\nNeon',
        onClick: () => {
          currentModel = 'Neon';
          modelBtn._text = 'Neon';
          mainMenu.hidden = true;
        },
      })
    );

    const res = await geminiAdapter.apply(
      { geminiEnabled: true, targetModel: 'Neon', geminiThinkingLevel: 'medium' },
      { doc, waitTimeoutMs: 400, postVerifyDelayMs: 0 }
    );

    assert.equal(res.status, 'switched');
    assert.equal(res.thinkingSupported, false);
    assert.equal(currentModel, 'Neon');
    assert.equal(mainMenu.hidden, true);
    assert.equal(toastMessages.length, 0);
  } finally {
    toast.showToast = origShowToast;
  }
});

test('geminiAdapter 切回模型后若按钮已直接显示目标思考等级（Hydrogen高 -> Neon高），直接跳过思考等级子菜单', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  const doc = new MockElement('html');
  const body = doc.appendChild(new MockElement('body'));
  const composer = body.appendChild(new MockElement('div', { className: 'input-area-container' }));
  const rich = composer.appendChild(new MockElement('rich-textarea'));
  rich.appendChild(new MockElement('div', { attrs: { contenteditable: 'true', role: 'textbox' } }));

  const mainMenu = body.appendChild(
    new MockElement('div', { attrs: { role: 'menu' }, className: 'mat-mdc-menu-panel', hidden: true })
  );
  mainMenu.onEscape = () => {
    mainMenu.hidden = true;
  };

  let menuOpenCount = 0;
  const modelBtn = composer.appendChild(
    new MockElement('button', {
      text: 'Hydrogen高',
      attrs: { 'aria-haspopup': 'menu' },
      rect: { left: 400, top: 500, right: 490, bottom: 536, width: 90, height: 36 },
      onClick: () => {
        mainMenu.hidden = !mainMenu.hidden;
        if (!mainMenu.hidden) menuOpenCount += 1;
      },
    })
  );
  composer.appendChild(
    new MockElement('button', {
      attrs: { 'aria-label': '使用麦克风' },
      rect: { left: 500, top: 500, right: 536, bottom: 536, width: 36, height: 36 },
    })
  );

  mainMenu.appendChild(
    new MockElement('button', {
      attrs: { role: 'menuitem', 'aria-checked': 'true' },
      text: '日常帮助\n4 Hydrogen',
    })
  );
  mainMenu.appendChild(
    new MockElement('button', {
      attrs: { role: 'menuitem', 'aria-checked': 'false' },
      text: '更深入的分析\nNeon',
      onClick: () => {
        modelBtn._text = 'Neon高';
        mainMenu.hidden = true;
      },
    })
  );
  mainMenu.appendChild(
    new MockElement('button', {
      attrs: { role: 'menuitem' },
      text: '思考等级 >',
    })
  );

  const res = await geminiAdapter.apply(
    { geminiEnabled: true, targetModel: 'Neon', geminiThinkingLevel: 'high' },
    { doc, waitTimeoutMs: 400, postVerifyDelayMs: 0, reasonTag: 'busy_fallback_restored' }
  );

  assert.equal(res.status, 'switched');
  assert.equal(res.modelChanged, true);
  assert.equal(res.thinkingChanged, false);
  assert.equal(modelBtn._text, 'Neon高');
  // 只需打开主菜单一次，绝不重复重开去碰思考等级子菜单
  assert.equal(menuOpenCount, 1);
});

test('geminiAdapter 页面延迟水合与骨架屏重建后仍耐心等待就绪，且取消时彻底清理残留遮罩', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  const doc = new MockElement('html');
  const body = doc.appendChild(new MockElement('body'));

  // 初始仅挂载骨架输入框（无模型按钮）
  const skeletonComposer = body.appendChild(new MockElement('div', { className: 'input-area-container' }));
  const skeletonRich = skeletonComposer.appendChild(new MockElement('rich-textarea'));
  skeletonRich.appendChild(new MockElement('div', { attrs: { contenteditable: 'true', role: 'textbox' } }));

  let currentModel = 'Hydrogen';
  let currentThinking = '低';

  // 160ms 后模拟 Angular 水合替换整个输入框容器并挂载模型切换按钮
  setTimeout(() => {
    skeletonComposer.hidden = true;
    skeletonComposer.isConnected = false;

    const liveComposer = body.appendChild(new MockElement('div', { className: 'input-area-container' }));
    const liveRich = liveComposer.appendChild(new MockElement('rich-textarea'));
    liveRich.appendChild(new MockElement('div', { attrs: { contenteditable: 'true', role: 'textbox' } }));

    const backdrop = body.appendChild(
      new MockElement('div', {
        className: 'cdk-overlay-backdrop cdk-overlay-backdrop-showing',
        hidden: true,
        onClick: () => {
          backdrop.hidden = true;
        },
      })
    );
    const mainMenu = body.appendChild(
      new MockElement('div', {
        attrs: { role: 'menu' },
        className: 'mat-mdc-menu-panel',
        hidden: true,
      })
    );
    const subMenu = body.appendChild(
      new MockElement('div', {
        attrs: { role: 'menu' },
        className: 'mat-mdc-menu-panel',
        hidden: true,
      })
    );

    const modelBtn = liveComposer.appendChild(
      new MockElement('button', {
        text: 'Hydrogen ^',
        attrs: { 'aria-haspopup': 'menu' },
        rect: { left: 400, top: 500, right: 490, bottom: 536, width: 90, height: 36 },
        onClick: () => {
          mainMenu.hidden = !mainMenu.hidden;
          backdrop.hidden = mainMenu.hidden;
        },
      })
    );
    liveComposer.appendChild(
      new MockElement('button', {
        attrs: { 'aria-label': '使用麦克风' },
        rect: { left: 500, top: 500, right: 536, bottom: 536, width: 36, height: 36 },
      })
    );

    mainMenu.appendChild(
      new MockElement('button', {
        attrs: { role: 'menuitem', 'aria-checked': 'false' },
        text: '更深入的分析\nNeon',
        onClick: () => {
          currentModel = 'Neon';
          modelBtn._text = 'Neon ^';
          mainMenu.hidden = true;
        },
      })
    );
    mainMenu.appendChild(
      new MockElement('button', {
        attrs: { role: 'menuitem' },
        text: '思考等级 >',
        onHover: () => {
          subMenu.hidden = false;
        },
      })
    );
    subMenu.appendChild(
      new MockElement('button', {
        attrs: { role: 'menuitemradio', 'aria-checked': 'false' },
        text: '中\n深度适中',
        onClick: () => {
          currentThinking = '中';
          // 刻意模拟菜单关闭但 .cdk-overlay-backdrop 残留，验证 closeAllMenus 会主动清理遮罩防卡死
          mainMenu.hidden = true;
          subMenu.hidden = true;
        },
      })
    );
  }, 160);

  const res = await geminiAdapter.apply(
    { geminiEnabled: true, targetModel: 'Neon', geminiThinkingLevel: 'medium' },
    { doc, waitTimeoutMs: 1200, postVerifyDelayMs: 0 }
  );

  assert.equal(res.status, 'switched');
  assert.equal(currentModel, 'Neon');
  assert.equal(currentThinking, '中');
  const stuckBackdrops = doc.querySelectorAll('.cdk-overlay-backdrop').filter((b) => !b.hidden);
  assert.equal(stuckBackdrops.length, 0);
});

test('config.js 最近运行记录写入、上限裁剪与清空', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  await config.appendRecentLog({ time: '2026-12-23T00:00:01Z', level: 'warn', site: 'gemini', event: 'test_1' });
  await config.appendRecentLog({ time: '2026-12-23T00:00:02Z', level: 'info', site: 'googleAiMode', event: 'switched' });
  const logs = await config.loadRecentLogs();
  assert.equal(logs.length, 2);
  assert.equal(logs[0].event, 'switched');

  await config.clearRecentLogs();
  assert.deepEqual(await config.loadRecentLogs(), []);
});

test('dom.log 序列化为完整 JSON 字符串并持久化诊断字段；waitFor(timeoutMs:0) 纯事件驱动等待不超时误报', async () => {
  const mem = createMemoryChromeStorage();
  global.chrome = mem.chrome;

  const captured = [];
  const origWarn = console.warn;
  console.warn = (...args) => captured.push(args);
  try {
    dom.log('warn', 'gemini', 'model_not_found', {
      targetModel: 'Neon',
      buttonText: 'Hydrogen ^',
      visibleItems: ['添加图片', 'Canvas'],
      toastMessage: '未找到目标模型：Neon',
    });
  } finally {
    console.warn = origWarn;
  }

  assert.equal(captured.length, 1);
  assert.equal(captured[0].length, 1);
  assert.equal(typeof captured[0][0], 'string');
  assert.match(captured[0][0], /"buttonText":"Hydrogen \^"/);
  assert.match(captured[0][0], /"visibleItems":\["添加图片","Canvas"\]/);

  await dom.sleep(20);
  const logs = await config.loadRecentLogs();
  assert.equal(logs.length, 1);
  assert.equal(logs[0].buttonText, 'Hydrogen ^');
  assert.deepEqual(logs[0].visibleItems, ['添加图片', 'Canvas']);

  // timeoutMs: 0 事件驱动等待：控件延迟出现后立即命中，被取消时立即退出
  let ready = false;
  setTimeout(() => {
    ready = true;
  }, 90);
  const waited = await dom.waitFor(() => (ready ? 'READY' : null), {
    timeoutMs: 0,
    intervalMs: 40,
    observeRoot: null,
  });
  assert.equal(waited, 'READY');

  let aborted = false;
  setTimeout(() => {
    aborted = true;
  }, 60);
  const cancelledRes = await dom.waitFor(() => null, {
    timeoutMs: 0,
    intervalMs: 40,
    observeRoot: null,
    shouldAbort: () => aborted,
  });
  assert.equal(cancelledRes, null);
});

test('content.js 会话状态机：仅对 Gemini 新发起会话改默认，旧会话保持原模型，新对话与首条升格均正常', async () => {
  let applyCalls = 0;
  let fakeNow = 10000;

  const mockAdapter = {
    siteKey: 'gemini',
    isTargetHost: () => true,
    isActivePage: () => true,
    apply: async () => {
      applyCalls += 1;
      return { status: 'switched' };
    },
  };

  let currentLoc = { hostname: 'gemini.google.com', pathname: '/app', search: '' };
  const ctrl = content.createSessionController({
    adapter: mockAdapter,
    config: { loadSettings: async () => config.DEFAULT_SETTINGS },
    dom,
    getLocation: () => currentLoc,
    getDocument: () => null,
    now: () => fakeNow,
  });

  // 1) 首次进入新对话 /app -> 触发 1 次
  let r = await ctrl.evaluate();
  assert.equal(r.action, 'executed');
  assert.equal(applyCalls, 1);

  // 2) 留在 /app 再次评估 -> 已处理，不再干预（尊重手动改选）
  r = await ctrl.evaluate();
  assert.equal(r.action, 'already_handled');
  assert.equal(applyCalls, 1);

  // 3) 用户发送首条消息，URL 升格为 /app/newchat123 -> 沿用原会话状态，绝不抢回
  ctrl.recordPromptSubmit(fakeNow);
  fakeNow += 1500;
  currentLoc = { hostname: 'gemini.google.com', pathname: '/app/newchat123', search: '' };
  r = await ctrl.evaluate();
  assert.equal(r.action, 'inherited');
  assert.equal(applyCalls, 1);

  // 4) 用户点击侧边栏打开历史旧会话 /app/oldchat999 -> 不改动原有模型与思考等级
  fakeNow += 500;
  ctrl.recordHistoryNavClick(fakeNow);
  currentLoc = { hostname: 'gemini.google.com', pathname: '/app/oldchat999', search: '' };
  r = await ctrl.evaluate();
  assert.equal(r.action, 'skipped_existing_chat');
  assert.equal(applyCalls, 1);

  // 5) 返回 /app 发起新对话 -> 新的会话纪元，正常触发 1 次
  currentLoc = { hostname: 'gemini.google.com', pathname: '/app', search: '' };
  r = await ctrl.evaluate();
  assert.equal(r.action, 'executed');
  assert.equal(applyCalls, 2);
});

test('content.js 繁忙降级自动恢复：谷歌自动切走模型时切回原模型与思考等级，手动改选绝不抢回且防死循环', async () => {
  let fakeNow = 20000;
  let liveButtonText = 'Neon 高';
  const restoreCalls = [];

  const mockAdapter = {
    siteKey: 'gemini',
    isTargetHost: () => true,
    isActivePage: () => true,
    getVisibleMenuPanels: () => [],
    findReadyComposerAndModelButton: () => ({
      composerInput: {},
      modelBtn: new MockElement('button', { text: liveButtonText }),
    }),
    parseModelButtonState: (btn) => geminiAdapter.parseModelButtonState(btn, dom),
    apply: async (settings, opts) => {
      restoreCalls.push({
        targetModel: settings.targetModel,
        thinkingLevel: settings.geminiThinkingLevel,
        skipThinkingLevel: Boolean(opts && opts.skipThinkingLevel),
        reasonTag: opts && opts.reasonTag,
      });
      // 模拟恢复成功
      const zhMap = { low: '低', medium: '中', high: '高' };
      liveButtonText = opts && opts.skipThinkingLevel
        ? settings.targetModel
        : `${settings.targetModel} ${zhMap[settings.geminiThinkingLevel] || '中'}`;
      return { status: 'switched', buttonText: liveButtonText };
    },
  };

  let currentLoc = { hostname: 'gemini.google.com', pathname: '/u/1/app/oldchat777', search: '' };
  const ctrl = content.createSessionController({
    adapter: mockAdapter,
    config: { loadSettings: async () => config.DEFAULT_SETTINGS },
    dom,
    getLocation: () => currentLoc,
    getDocument: () => null,
    now: () => fakeNow,
    oldChatSettleMs: 1000,
    manualMenuWindowMs: 3000,
  });

  // 1) 打开旧会话：不修改其原本的“Neon 高”
  const openRes = await ctrl.evaluate();
  assert.equal(openRes.action, 'skipped_existing_chat');
  assert.equal(restoreCalls.length, 0);

  // 2) 水合稳定后采样基线为“Neon 高”
  fakeNow += 1200;
  const baselineRes = await ctrl.checkGeminiBusyFallback();
  assert.equal(baselineRes.action, 'baseline_captured');
  assert.deepEqual(ctrl.getExpectedGeminiState(), {
    raw: 'Neon 高',
    model: 'Neon',
    thinkingLevel: 'high',
  });

  // 3) 模拟 Neon 繁忙：无手动菜单点击，谷歌自动将按钮降级为“Hydrogen” -> 自动恢复为“Neon 高”（原模型与原思考等级）
  fakeNow += 2000;
  liveButtonText = 'Hydrogen';
  const recoverRes = await ctrl.checkGeminiBusyFallback();
  assert.equal(recoverRes.action, 'restored');
  assert.equal(restoreCalls.length, 1);
  assert.equal(restoreCalls[0].targetModel, 'Neon');
  assert.equal(restoreCalls[0].thinkingLevel, 'high');
  assert.equal(restoreCalls[0].reasonTag, 'busy_fallback_restored');
  assert.equal(liveButtonText, 'Neon 高');

  // 4) 模拟用户手动点开模型菜单改选为“Hydrogen” -> 更新基线为“Hydrogen”，绝不抢回
  fakeNow += 1000;
  ctrl.recordManualModelMenuAction(fakeNow);
  liveButtonText = 'Hydrogen';
  fakeNow += 500;
  const manualRes = await ctrl.checkGeminiBusyFallback();
  assert.equal(manualRes.action, 'manual_updated');
  assert.equal(restoreCalls.length, 1);
  assert.equal(ctrl.getExpectedGeminiState().model, 'Hydrogen');

  // 5) 超过手选窗口后校验：仍保持“Hydrogen”，不触发任何恢复
  fakeNow += 5000;
  const stayRes = await ctrl.checkGeminiBusyFallback();
  assert.equal(stayRes.action, 'matched');
  assert.equal(restoreCalls.length, 1);

  // 6) 再次手动改回 Neon 中，验证 5 秒突发窗口内最多恢复 2 次防死循环，且超过 5 秒冷却后自动恢复可用
  ctrl.recordManualModelMenuAction(fakeNow);
  liveButtonText = 'Neon 中';
  fakeNow += 300;
  await ctrl.checkGeminiBusyFallback();
  fakeNow += 4000;

  liveButtonText = '自动';
  await ctrl.checkGeminiBusyFallback();
  fakeNow += 1000;
  liveButtonText = '自动';
  await ctrl.checkGeminiBusyFallback();
  fakeNow += 1000;
  liveButtonText = '自动';
  const limitRes = await ctrl.checkGeminiBusyFallback();
  assert.equal(limitRes.action, 'recovery_limit_reached');

  // 超过 5 秒滑动窗口后，再次发生降级仍能正常自动切回
  fakeNow += 5500;
  liveButtonText = '自动';
  const afterCooldownRes = await ctrl.checkGeminiBusyFallback();
  assert.equal(afterCooldownRes.action, 'restored');
  assert.equal(liveButtonText, 'Neon 中');
});
