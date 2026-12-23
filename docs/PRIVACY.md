# Privacy Policy / 隐私政策

**Effective Date / 生效日期**: 2026-12-23  
**Extension / 适用扩展**: Default Model Switcher for Gemini & Google AI（默认模型切换助手 for Gemini & Google AI）

---

## English

### 1. Data Collection
This extension **does not collect, transmit, sell, or share** any personal data, prompts, chat content, search queries, browsing history, or account credentials with any third party.

### 2. Local Storage Usage
The extension requests only the `storage` permission to store functional preferences locally in your browser:
- `chrome.storage.sync` (`gdm_settings`): stores your per-site toggles, preferred target model name, Gemini thinking level, and UI language preference so your configuration syncs across your signed-in browser instances.
- `chrome.storage.local` (`gdm_scanned_models`, `gdm_recent_logs`): caches model names scanned from the page menu (for quick-fill chips in the popup) and up to 40 local diagnostic entries (for optional user-initiated troubleshooting).

All data remains strictly inside your browser storage. The extension contains no remote servers, analytics, telemetry, or advertising SDKs.

### 3. Host Scope
Content scripts run exclusively on:
- `https://gemini.google.com/*`
- `https://www.google.com/*`

No other websites are accessed or modified.

---

## 简体中文

### 1. 数据收集声明
本扩展**不收集、不传输、不出售也不与任何第三方共享**用户的任何个人身份信息、对话内容、搜索查询、浏览历史或账号凭据。

### 2. 本地存储用途
本扩展仅请求浏览器 `storage` 权限，用于在用户本地浏览器中保存以下非敏感功能数据：
- `chrome.storage.sync`（键 `gdm_settings`）：保存用户自行设置的站点开关、目标模型名称、Gemini 思考等级与界面语言偏好，以便在用户本人登录的浏览器间同步配置。
- `chrome.storage.local`（键 `gdm_scanned_models`、`gdm_recent_logs`）：在本地缓存页面菜单中扫描到的模型名称（用于设置面板快捷填入）及最近 40 条本地运行状态记录（仅用于用户主动展开查看或手动复制排障）。

上述所有数据均完全留存在用户浏览器存储中，本扩展不包含任何远程服务器、统计埋点或广告 SDK。

### 3. 网站访问范围
本扩展仅在以下两个域名中注入内容脚本以完成自动切换模型操作，不访问其他任何网站：
- `https://gemini.google.com/*`
- `https://www.google.com/*`
