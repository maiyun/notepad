# ClickGo Notepad

完整的 ClickGo 网页/Native 示例，采用免 Rust 通用壳桌面项目结构（`app/` 源码、`web/` 运行资源与 `manifest.json`、`icons/icon.png`），使用全局 ClickGo Compiler。`npm run check` 检查 TypeScript；`npm run build` 编译 TypeScript 并生成 `web/app.cga`；`npm run run`（或 `tsc && clickgo --run .`）本地运行；`clickgo --native` 打包到 `release/`。

## 文本统计与验证

- `app/lib/text.ts` 提供文档文本统计与光标/选区计算；按 Unicode 码点计数，选区/光标输入为 UTF-16 偏移。Form 保留业务判断和状态流转。
- 非生产自动回归测试统一放在 `abox/test/`，不参与业务执行且不进入桌面安装包；`npm run build` 后运行 `npm test` 验证文本统计、命令、关闭确认、文件打开和编码边界。
- 跨平台自动构建与发布由 `.github/workflows/release.yml` 完成，覆盖 `linux-x64`、`linux-arm64`、`win-x64`、`win-arm64`、`mac-arm64`、`mac-x64` 六端并产出 `SHA256SUMS.txt`。

## 更新检测

- 桌面更新源在 `web/manifest.json` 的 `update` 段启用，指向 GitHub Releases 最新清单 `https://github.com/maiyun/notepad/releases/latest/download/latest.json`。整包与 `.cga` 热更新两套版本分离：
  - 整包发布（`.github/workflows/release.yml`，触发 `v*`）写入顶层 `version` 与 6 端 `platforms`，`cga.version` 独立读取 `app/config.json` 的 `version`；整包版本以 `web/manifest.json` 为唯一来源。
  - 纯 `.cga` 热更新（`.github/workflows/release-cga.yml`，触发 `cga-v*`）仅构建 `web/app.cga`，保持最新 Release 的整包顶层 `version` 与 `platforms` 不变，仅更新 `latest.json` 的 `cga` 段（版本取自 `app/config.json`）并覆盖上传 `app.cga` 与 `latest.json`。
- `app/form/main.ts` 使用 ClickGo 10.3.0 内置跨宿主更新流程 `clickgo.system.update.prompt(this, { automatic, beforeInstall, onStatus })`，并在 `app/config.json` 声明 `update` 清单地址以同时兼容独立网页、Native 与 WebOS 自持 `.cga` 更新。挂载后自动静默检测，菜单支持手动检测；仅通过 `beforeInstall` 接入未保存文档确认，并由 `onStatus` 同步状态栏、编辑锁定与失败恢复。

## Native 窗口与托管

- App 固定标识为 `net.maiyun.clickgo-notepad`，在 `app/config.json` 与 `web/manifest.json` 保持一致；Native 持久存储按此标识区分。
- 窗口尺寸（`width: 800`、`height: 600`、`minWidth: 360`、`minHeight: 240`）、无边框（`frame: false`）、背景色、权限上限（`permissions` / `pregrant`）、多开（`singleInstance: false`）、文件关联/拖入（`openFiles: true`）、本地 MCP（`mcp`）及打包配置（`build`）统一声明在 `web/manifest.json`。
- 使用 ClickGo Native 内置启动页（`window.splashLogo` 为 `logo.png`，应用主图标与任务栏图标取自 `build.icon` 即 `icons/icon.png`），窗体标题栏使用包内图标 `/package/res/icon.png`；`app/app.ts` 启动时设置主色 `oklch(.78 .13 175)`（传入 `this` 以兼容多任务宿主隔离）并按异步 `clickgo.storage` 持久化主题偏好调用 `clickgo.theme.applyMode(this, mode, { light: '/clickgo/theme/software-light', dark: '/clickgo/theme/software-dark' })`（独立宿主 `global` 下 `system` 自动跟随 `dom.is.dark` 热切 `software-*`，WebOS 下 `system` 无条件继承桌面当前主题，无需业务手写监听），主 Form 挂载后异步恢复 `clickgo.storage` 中的视图偏好（自动换行、状态栏、行间距、字号、字体、主题）。更新菜单入口按 `clickgo.host.can('update', this)` 条件展示，最小化/最大化由 `<form>` 自动经宿主窗口驱动处理。
- 桌面打包图标使用单张 `icons/icon.png`（由 `web/manifest.json` 的 `build.icon` 指定），打包时自动转换为各平台所需图标格式。
- File → Exit 和 Form 的 `@close` 共用 `exit()`，未保存时使用 ClickGo `confirm`（保存 / 放弃 / 取消）；取消保存、保存失败或正在写入时不关闭。确认期间锁定编辑并防止重复确认。全新空文档可直接关闭，已打开文件清空后仍须确认。
- 新空白文档为未修改，状态显示 Ready；只有正文实际变化才递增 revision 并标记未保存。打开/新建同步输入基线，更新检测及内容未变的输入通知不改文档状态；未命名的空文档仍可首次保存。

## 文件打开

- `web/manifest.json` 启用 `openFiles: true` 并关闭单实例（`singleInstance: false`）；主 Form 的 `onOpenFiles` 接收框架统一事件，在 `access` 暂存忙碌期间的文件请求。所有打开、保存与命令路径均使用完整 ClickGo 标准 VFS 路径（如 `/storage/...` 或 `/mounted/...`），通过 `clickgo.fs.openDialog` / `saveDialog` 与 `clickgo.fs.getContent` / `putContent` 读写。Notepad 每次请求只处理首个真实文件，不限扩展名，内容通过框架 `tool.decodeText` 按 BOM/严格 UTF-8 识别，失败时让用户显式选择。
- 菜单和外部文件请求共用 `_openFile()`；替换未保存文档前必须完成保存、放弃或取消流程。

## 文本编码

- 编解码使用 ClickGo `tool.decodeText`/`encodeText`；契约以框架类型为准。Form 保留 `encoding`/`bom`；新建默认 UTF-8 无 BOM，打开提交成功后才更新正文和编码，保存保持当前编码/BOM 及正文换行。
- 状态栏编码项打开 `form/encoding`；Reopen 共用 `document.open` 并处理未保存修改，Convert 共用 `document.encoding`，仅实际变更时递增 revision 并标记未保存。无效字节、取消及编码失败保留原文档，编码失败不写盘。
- `document.read` 返回 `encoding`/`bom`；打开命令可指定 `encoding`，保存命令不隐式转换。乱码与取消/失败回归在 `abox/test/encoding.mjs`。

## AI 命令接入

- `app/lib/command.ts` 在主 Form 挂载时注册公开命令，框架随 Form 销毁自动解除；菜单、快捷键和代理共用命令及文件操作。命令名稳定，不嵌入 `taskId` 或 `formId`，Notepad 保持单文档。
- `document.read` 分页返回 UTF-16 偏移与修订号；编辑、新建、打开和保存要求 `expectedRevision`。用户输入、代理编辑、文档切换及保存到新路径更新 `revision`；旧快照不执行修改。编辑只更改内存，保存失败不提交新文件身份，写入期间新增编辑仍未保存。
- `web/manifest.json` 启用 `mcp`（`enabled: true`、`discovery: true`、`autoStart: true`）并授予 `mcp.info` 权限。Help → AI Access 直接调用框架内置 `clickgo.command.showAgentGuide(this)` 展示网页、MCP、CLI 接入说明与公开命令面板，无需自建 AI 说明窗体。公开命令与默认说明不包含凭据。
