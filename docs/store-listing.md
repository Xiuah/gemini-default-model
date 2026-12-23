# Chrome Web Store & Edge Add-ons 上架文案模板

## 1. 商店名称（符合非官方工具命名规范）

- 中文：`默认模型切换助手 for Gemini & Google AI`
- 英文：`Default Model Switcher for Gemini & Google AI`

## 2. 简短描述（132 字符以内）

- 中文：`自动将 Gemini 网页版新会话与 Google 搜索 AI 模式的默认模型及思考等级无感切换为指定配置，并在繁忙自动降级时切回原模型。`
- 英文：`Silently switch new Gemini chats and Google Search AI Mode to your preferred default model & thinking level, with automatic busy-fallback recovery.`

## 3. 隐私权页必填说明（Privacy Practices）

### Single purpose（单一用途）
> Automatically switch the selected AI model (and thinking level on Gemini Web) on `gemini.google.com` and `www.google.com` AI Mode to the user's configured default, and restore the conversation's previous model if automatically downgraded due to high traffic.

### `storage` 权限理由
> Used solely to persist user preferences (site toggles, preferred model name, and Gemini thinking level) in `chrome.storage.sync`, and to cache locally scanned model names and recent diagnostic entries in `chrome.storage.local` for the popup UI.

### Host permissions 理由（`https://gemini.google.com/*`, `https://www.google.com/*`）
> Required exclusively to detect the model selector controls on Gemini Web and Google Search AI Mode pages and trigger the user's chosen default model option. The extension does not run on any other domain and makes zero external network requests.

### Data usage（数据使用勾选）
- 不收集任何用户数据（全部数据类别不勾选）
- 隐私政策 URL：发布到 GitHub 后填写 `https://github.com/<你的用户名>/<仓库名>/blob/main/docs/PRIVACY.md`

## 4. 上架素材清单

- 发布包：运行 `node scripts/package.js` 生成的 `dist/gemini-default-model-v0.1.0.zip`
- 图标：`extension/icons/icon128.png`（128×128 PNG）
- 商店截图：自行截取 1–3 张 **`1280×800`** 或 **`640×400`** PNG/JPEG（建议包含 Popup 设置面板 + Gemini 自动切至 `Neon 中` 效果）
