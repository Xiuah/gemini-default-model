# 默认模型切换助手 for Gemini & Google AI

[English](README.md) | 简体中文

零构建依赖的纯原生 Chrome / Edge **Manifest V3** 扩展，用于在 **Gemini 网页版**与 **Google 搜索 AI 模式**中自动无感切换到你预设的默认模型与思考等级。

## 核心功能

- **Gemini 网页版（`gemini.google.com`）**
  - 仅对**新发起的对话**（`/app`、`/gem/<id>` 及「发起新对话」）自动无感切换默认模型与思考等级（默认 `Neon` + `中`）。
  - **不改动历史旧对话**原本的模型与思考等级；自动跳过不支持手动选模型的 `/agent` 页面；对无思考等级入口的「任务」模式静默完成模型切换不弹窗打扰。
  - **繁忙降级自动切回**：当所用模型因繁忙被谷歌自动降级为其他模型时，自动无感切回该对话原本的模型与思考等级；你手动点开模型菜单改选时绝不抢回。
- **Google 搜索 AI 模式（`www.google.com`）**
  - 覆盖显式 AI 模式页（`udm=50` / `/aimode`）、Google 首页搜索框，以及搜索结果「全部」页聚焦搜索栏后动态出现的 `+` 菜单，自动无感选中目标模型（默认 `Neon`）。
- **无感切换、中英双语与最小权限**
  - 自动切换期间瞬时隐藏弹层菜单并禁用过渡动画，避免肉眼闪烁；
  - 完整支持 **中文（简体）** 与 **English**（内置 `_locales/zh_CN` 与 `_locales/en`），默认跟随浏览器语言，同时支持在 Popup 顶部一键切换 `EN / 中文`；
  - 设置面板支持分站点开关、任意未来新模型名自由输入、最近扫描模型快捷填入、Gemini 思考等级选择及可折叠「最近运行记录」一键复制排障；
  - 仅申请最小 `storage` 权限，零外部网络请求，详见 [隐私声明](docs/PRIVACY.md)。

## 仓库目录结构

```text
├── extension/                 # 纯净的扩展运行时目录（可直接加载或整目录打包）
│   ├── _locales/              # Chrome 官方国际化词条（en、zh_CN）
│   ├── adapters/              # 分站点 DOM 适配层（gemini.js、google-ai-mode.js）
│   ├── icons/                 # 16 / 48 / 128 PNG 图标
│   ├── popup/                 # 设置面板界面
│   ├── shared/                # 双语 i18n、配置存储、DOM 工具与居中 Toast
│   ├── content.js             # SPA 路由监听、串行调度器与繁忙降级恢复守卫
│   └── manifest.json          # Manifest V3 声明
├── tests/                     # 基于 Node.js 内置 node:test 的零依赖单元测试
├── scripts/                   # 零依赖 POSIX 路径 .zip 发布打包脚本
├── docs/                      # 隐私政策与商店上架文案模板
├── LICENSE
├── README.md
└── README.zh-CN.md
```

## 安装方式

1. 克隆本仓库源码，或从 Releases 下载 `.zip` 发布包并解压。
2. 在浏览器打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择仓库内的 **`extension/`** 目录（如使用 Release 压缩包则选择解压后的目录）。
4. 点击浏览器工具栏右上角的扩展拼图图标并将本扩展固定，即可随时配置目标模型、思考等级与界面语言。

## 本地测试与打包（Node.js 24+，无需 `npm install`）

```bash
# 运行全部单元测试
node --test tests/extension.test.js

# 生成可上传 Chrome / Edge 商店与 GitHub Releases 的干净 .zip 包
node scripts/package.js
```

打包产物输出至 `dist/gemini-default-model-v<version>.zip`。

## 许可证

[MIT](LICENSE)
