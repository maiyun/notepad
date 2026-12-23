import * as clickgo from 'clickgo';
import encodingFrm, { type IEncodingChoice } from './encoding/encoding';
import * as lCommand from '../lib/command';
import * as lText from '../lib/text';

/** --- 文本文件优先显示常用格式，同时允许用户处理其他纯文本文件 --- */
const fileFilters = [
    {
        'name': 'Text Files',
        'accept': ['txt', 'json'],
    },
    {
        'name': 'All Files',
        'accept': ['*'],
    },
];

export default class extends clickgo.form.AbstractForm {

    public title = 'New file - ClickGo Notepad';

    /** --- 未处理的文件请求与系统主题监听清理，不参与界面响应式状态 --- */
    public access = {
        'openFiles': [] as string[],
        'stopThemeWatch': null as (() => void) | null,
    };

    /** --- 当前正文的解码及待保存编码，新建默认 UTF-8 --- */
    public encoding: clickgo.tool.TTextEncoding = 'utf-8';

    /** --- 保存时保留文件头 BOM，GB18030 始终为 false --- */
    public bom = false;

    /** --- 状态栏显示当前实际采用的编码与 BOM --- */
    public get encodingLabel(): string {
        if (this.encoding === 'utf-8') {
            return this.bom ? 'UTF-8 BOM' : 'UTF-8';
        }
        if (this.encoding === 'gb18030') {
            return 'GB18030';
        }
        const label = this.encoding === 'utf-16le' ? 'UTF-16 LE' : 'UTF-16 BE';
        return this.bom ? label : `${label} (no BOM)`;
    }

    /** --- 当前是否存在未保存的编辑，空白新文档初始为未修改 --- */
    public nosave = false;

    /** --- 文件地址 --- */
    public file: string = '';

    /** --- 文本内容 --- */
    public text: string = '';

    /** --- 上次处理的正文，用于区分实际编辑与内容未变的输入通知 --- */
    private _observedText = '';

    /** --- 当前选区，使用 Text 控件提供的原生双向绑定 --- */
    public selectionStart = 0;

    public selectionEnd = 0;

    /** --- 是否自动换行 --- */
    public wordWrap = true;

    /** --- 是否显示底部状态栏 --- */
    public showStatusBar = true;

    /** --- 编辑器行间距 --- */
    public lineHeight: lCommand.TLineHeight = '1.4';

    /** --- 编辑器字号（px） --- */
    public fontSize: lCommand.TFontSize = '13';

    /** --- 编辑器字体 --- */
    public fontFamily: lCommand.TFontFamily = 'system';

    /** --- 主题模式，system 跟随系统亮/暗色 --- */
    public theme: lCommand.TThemeMode = 'system';

    /** --- 编辑器文本区域的内联排版样式 --- */
    public get editorStyle(): Record<string, string> {
        return {
            'line-height': this.lineHeight,
            'font-size': `${this.fontSize}px`,
            'font-family': this.fontFamily === 'mono' ? 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace' : 'inherit',
        };
    }

    /** --- 避免重复显示更新检测对话框 --- */
    public checkingUpdate = false;

    /** --- 下载或安装时显示的状态 --- */
    public updateStatus = '';

    /** --- 安装启动后禁止继续修改文档 --- */
    public installingUpdate = false;

    /** --- 避免保存操作并发覆盖文档状态 --- */
    private _saving = false;

    /** --- 避免并发读取 Native 交给应用的文件 --- */
    public openingFiles = false;

    /** --- 文档内容或身份变化时递增，阻止代理覆盖旧快照 --- */
    public revision = 0;

    /** --- 避免重复关闭确认，确认期间锁住文档内容 --- */
    public closing = false;

    /** --- 不同命令操作同一文档时共用的可用条件 --- */
    public get commandDisabledReason(): string | true {
        if (this.installingUpdate || this.closing) {
            return 'The document is closing or an update is being installed.';
        }
        if (this._saving || this.openingFiles || this.loading) {
            return 'A document operation is in progress.';
        }
        return true;
    }

    /** --- 文档字符数，Unicode 扩展字符按一个字符计算 --- */
    public get characterCount(): number {
        return lText.summarize(this.text).characterCount;
    }

    /** --- 文档总行数，空文档也有第一行 --- */
    public get lineCount(): number {
        return lText.summarize(this.text).lineCount;
    }

    /** --- 当前选中的字符数 --- */
    public get selectionCount(): number {
        return lText.countSelection(this.text, this.selectionStart, this.selectionEnd);
    }

    /** --- 光标所在行 --- */
    public get cursorLine(): number {
        return lText.cursorPosition(this.text, this.selectionEnd).line;
    }

    /** --- 光标所在列，Unicode 扩展字符按一列计算 --- */
    public get cursorColumn(): number {
        return lText.cursorPosition(this.text, this.selectionEnd).column;
    }

    /** --- 当前文档的换行符类型 --- */
    public get lineEnding(): 'CRLF' | 'CR' | 'LF' {
        return lText.summarize(this.text).lineEnding;
    }

    /** --- 状态栏左侧文本 --- */
    public get documentStatus(): string {
        if (this.updateStatus) {
            return this.updateStatus;
        }
        if (this._saving) {
            return 'Saving…';
        }
        if (this.nosave) {
            return 'Unsaved';
        }
        return this.file ? 'Saved' : 'Ready';
    }

    /** --- 状态栏左侧语义颜色 --- */
    public get documentStatusType(): 'primary' | 'warning' | 'cg' {
        if (this.updateStatus) {
            return 'cg';
        }
        return this.nosave ? 'warning' : 'primary';
    }

    /** --- 当前宿主是否支持桌面程序更新检测 --- */
    public get canCheckUpdates(): boolean {
        return clickgo.host?.can ? clickgo.host.can('update') : clickgo.isNative();
    }

    /**
     * --- 启动后注册命令、恢复持久视图偏好、监听系统亮/暗色切换并按宿主能力自动检测更新 ---
     * @returns 无
     */
    public async onMounted(): Promise<void> {
        lCommand.register(this);
        await this._restoreViewPreferences();
        if (clickgo.modules?.vue?.watch && clickgo.dom?.is) {
            this.access['stopThemeWatch'] = clickgo.modules.vue.watch(
                () => clickgo.dom.is.dark,
                (): void => {
                    if (this.theme === 'system') {
                        this._applyTheme();
                    }
                },
            );
        }
        this._continueOpenFiles();
        if (!this.canCheckUpdates) {
            return;
        }
        clickgo.system.update.onState(this, (state): void => {
            if (state.status === 'downloading' && this.checkingUpdate) {
                this.updateStatus = state.progress ? `Downloading update… ${Math.floor(state.progress.percent)}%` : 'Downloading update…';
            }
            if (state.errorCode === 'install-failed') {
                void this._updateInstallFailed();
            }
        });
        this.checkUpdates(true).catch((): void => {
            return;
        });
    }

    /**
     * --- 窗体销毁前释放系统主题监听 ---
     * @returns 无
     */
    public onBeforeUnmount(): void {
        this.access['stopThemeWatch']?.();
        this.access['stopThemeWatch'] = null;
    }

    /**
     * --- 宿主外部文件请求共用业务打开流程；单文档应用每次只接收首个文件 ---
     * @param paths 完整 ClickGo 标准路径（如 /storage/... 或 /mounted/...）
     * @returns 无，忙碌时暂存；未保存确认仍由本窗体完成
     */
    public onOpenFiles(paths: string[]): void {
        const file = paths[0];
        if (!file || this.access['openFiles'].includes(file)) {
            return;
        }
        this.access['openFiles'].push(file);
        this._continueOpenFiles();
    }

    /**
     * --- 检测桌面程序更新 ---
     * @param automatic 是否为启动时自动检测
     * @returns 无
     */
    public async checkUpdates(automatic: boolean = false): Promise<void> {
        if (this.checkingUpdate || this.closing) {
            return;
        }
        this.checkingUpdate = true;
        if (!automatic) {
            this.updateStatus = 'Checking for updates…';
        }
        try {
            if (!this.canCheckUpdates) {
                if (!automatic) {
                    await clickgo.form.dialog(this, 'Update checks are available in the desktop app.');
                }
                return;
            }
            const result = await clickgo.system.update.check(this);
            if (!clickgo.form.get(this.formId) || this.closing) {
                return;
            }
            if (!result) {
                if (!automatic) {
                    await clickgo.form.dialog(this, 'Unable to check for updates. Please try again later.');
                }
                return;
            }
            if (automatic && (result.status !== 'available') && (result.status !== 'downloaded')) {
                return;
            }
            let message: string;
            switch (result.status) {
                case 'available': {
                    const action = await clickgo.form.dialog(this, {
                        'title': 'Update Available',
                        'content': clickgo.tool.escapeHTML(`Version ${result.version ?? result.currentVersion} is available. Current version: ${result.currentVersion}. Download it now?`),
                        'buttons': ['Later', 'Download'],
                    });
                    if ((action !== 'Download') || !clickgo.form.get(this.formId)) {
                        return;
                    }
                    this.updateStatus = 'Downloading update…';
                    const download = await clickgo.system.update.download(this);
                    this.updateStatus = '';
                    if (!clickgo.form.get(this.formId)) {
                        return;
                    }
                    if (!download || download.status !== 'downloaded') {
                        await clickgo.form.dialog(this, 'Unable to download the update. Please check your connection and try again later.');
                        return;
                    }
                    await this._installDownloadedUpdate();
                    return;
                }
                case 'downloaded': {
                    await this._installDownloadedUpdate();
                    return;
                }
                case 'up-to-date': {
                    message = `You are using the latest version (${result.currentVersion}).`;
                    break;
                }
                case 'disabled': {
                    message = 'Update checks are available in the installed desktop app. They are disabled in development and portable builds.';
                    break;
                }
                default: {
                    message = 'Unable to check for updates. Please check your connection and try again later.';
                }
            }
            await clickgo.form.dialog(this, { 'title': 'Check for Updates', 'content': clickgo.tool.escapeHTML(message) });
        }
        catch {
            if (!automatic) {
                await clickgo.form.dialog(this, 'Unable to check for updates. Please try again later.');
            }
        }
        finally {
            this.updateStatus = this.installingUpdate ? 'Restarting to install update…' : '';
            this.checkingUpdate = this.installingUpdate;
        }
    }

    /**
     * --- 用户确认并保存文档后安装已下载的更新 ---
     * @returns 无，取消和保存失败时保留已下载的包
     */
    private async _installDownloadedUpdate(): Promise<void> {
        const action = await clickgo.form.dialog(this, {
            'title': 'Update Ready',
            'content': 'The update has been downloaded. Restart and install it now?',
            'buttons': ['Later', 'Restart and Install'],
        });
        if ((action !== 'Restart and Install') || !clickgo.form.get(this.formId) || this.closing) {
            return;
        }
        if (this.nosave && (this.text || this.file)) {
            const save = await clickgo.form.dialog(this, {
                'title': 'Unsaved Changes',
                'content': 'Save your document before installing the update.',
                'buttons': ['Cancel', 'Save'],
            });
            if ((save !== 'Save') || !await this.save()) {
                return;
            }
        }
        if (!clickgo.form.get(this.formId) || (this.nosave && (this.text || this.file)) || this._saving || this.closing) {
            return;
        }
        this.installingUpdate = true;
        this.updateStatus = 'Restarting to install update…';
        try {
            const result = await clickgo.system.update.install(this);
            if (!result || result.status !== 'restarting') {
                await this._updateInstallFailed();
            }
        }
        catch {
            await this._updateInstallFailed();
        }
    }

    /**
     * --- 安装启动失败时恢复编辑；事件与调用返回共用，避免重复提示 ---
     * @returns 无
     */
    private async _updateInstallFailed(): Promise<void> {
        if (!this.installingUpdate) {
            return;
        }
        this.installingUpdate = false;
        this.checkingUpdate = false;
        this.updateStatus = '';
        if (clickgo.form.get(this.formId)) {
            await clickgo.form.dialog(this, 'Unable to start the update installer. Your document is safe; please try again later.');
        }
    }

    /**
     * --- 正文实际变化时才递增修订号并标记未保存 ---
     * @returns 更新编辑状态，内容未变时无操作
     */
    public onInput(): void {
        if (this.text === this._observedText) {
            return;
        }
        this._observedText = this.text;
        ++this.revision;
        this.nosave = true;
    }

    /**
     * --- 代理编辑更新与输入控件一致的未保存状态 ---
     * @param start UTF-16 起始偏移
     * @param end UTF-16 结束偏移，不包含该位置
     * @param text 替换文本
     * @returns 更新内容与选区
     */
    public editDocument(start: number, end: number, text: string): void {
        const next = this.text.slice(0, start) + text + this.text.slice(end);
        if (next !== this.text) {
            this.text = next;
            this.onInput();
        }
        this.selectionStart = start + text.length;
        this.selectionEnd = this.selectionStart;
    }

    /**
     * --- 菜单和快捷键进入共享的新建命令 ---
     * @returns 命令结果
     */
    public toNew(): Promise<clickgo.command.TResult> {
        return clickgo.command.execute(this, 'document.new', { 'expectedRevision': this.revision });
    }

    /**
     * --- 确认未保存内容后新建文档 ---
     * @param signal 代理取消信号
     * @returns 是否完成新建
     */
    public async newDocument(signal?: AbortSignal): Promise<boolean> {
        if (this.commandDisabledReason !== true || signal?.aborted) {
            return false;
        }
        this.openingFiles = true;
        try {
            if (!await this._confirmOpenFile('creating a new document', signal) || signal?.aborted) {
                return false;
            }
            this.nosave = false;
            this.file = '';
            this.encoding = 'utf-8';
            this.bom = false;
            this.text = '';
            this._observedText = '';
            this.selectionStart = 0;
            this.selectionEnd = 0;
            this.title = 'New file - ClickGo Notepad';
            ++this.revision;
            return true;
        }
        finally {
            this.openingFiles = false;
            this._continueOpenFiles();
        }
    }

    /**
     * --- 菜单和快捷键进入共享的打开命令 ---
     * @returns 命令结果
     */
    public open(): Promise<clickgo.command.TResult> {
        return clickgo.command.execute(this, 'document.open', { 'expectedRevision': this.revision });
    }

    /**
     * --- 打开给定标准路径；省略路径时弹出当前宿主文件选择框 ---
     * @param path 完整 ClickGo 标准路径（如 /storage/... 或 /mounted/...）
     * @param signal 代理取消信号
     * @param encoding 显式解码；省略时按 BOM/严格 UTF-8 识别
     * @returns 是否完成打开
     */
    public async openDocument(path?: string, signal?: AbortSignal, encoding?: clickgo.tool.TTextEncoding): Promise<boolean> {
        if (this.commandDisabledReason !== true || signal?.aborted) {
            return false;
        }
        this.openingFiles = true;
        try {
            if (!path) {
                const paths = await clickgo.fs.openDialog(this, { 'filters': fileFilters });
                path = paths?.[0];
            }
            if (!path || signal?.aborted) {
                return false;
            }
            return await this._openFile(path, signal, encoding);
        }
        finally {
            this.openingFiles = false;
            this._continueOpenFiles();
        }
    }

    /**
     * --- 读取 Native 在启动、文件关联或拖入时交给应用的文件 ---
     * @returns 无
     */
    private async _openPendingFiles(): Promise<void> {
        if (this.commandDisabledReason !== true) {
            return;
        }
        const file = this.access['openFiles'].shift();
        if (!file) {
            return;
        }
        this.openingFiles = true;
        try {
            await this._openFile(file);
        }
        finally {
            this.openingFiles = false;
            this._continueOpenFiles();
        }
    }

    /**
     * --- 菜单和快捷键进入共享的保存命令 ---
     * @returns 命令结果
     */
    public saveCommand(): Promise<clickgo.command.TResult> {
        return clickgo.command.execute(this, 'document.save', { 'expectedRevision': this.revision });
    }

    /**
     * --- 菜单进入共享的另存为命令 ---
     * @returns 命令结果
     */
    public saveAs(): Promise<clickgo.command.TResult> {
        return clickgo.command.execute(this, 'document.saveAs', { 'expectedRevision': this.revision });
    }

    /**
     * --- 保存当前文档，未命名时让用户选择路径 ---
     * @param signal 代理取消信号
     * @returns 是否保存了当前内容，取消或失败为 false
     */
    public async save(signal?: AbortSignal): Promise<boolean> {
        if (this._saving || this.installingUpdate || signal?.aborted) {
            return false;
        }
        if (!this.nosave && this.file) {
            return true;
        }
        this._saving = true;
        const revision = this.revision;
        try {
            const path = this.file || await clickgo.fs.saveDialog(this, {
                'filters': fileFilters,
                'defaultName': 'untitled.txt',
            });
            if (!path || signal?.aborted || revision !== this.revision) {
                return false;
            }
            return await this._writeDocument(path, signal);
        }
        finally {
            this._saving = false;
            this._continueOpenFiles();
        }
    }

    /**
     * --- 另存为给定标准路径，省略路径时弹出当前宿主文件保存框 ---
     * @param path 完整 ClickGo 标准路径（如 /storage/... 或 /mounted/...）
     * @param signal 代理取消信号
     * @returns 是否完成保存，取消或失败为 false
     */
    public async saveDocumentAs(path?: string, signal?: AbortSignal): Promise<boolean> {
        if (this.commandDisabledReason !== true || signal?.aborted) {
            return false;
        }
        this._saving = true;
        const revision = this.revision;
        try {
            path ??= await clickgo.fs.saveDialog(this, {
                'filters': fileFilters,
                'defaultName': this.file ? this.file.slice(this.file.lastIndexOf('/') + 1) : 'untitled.txt',
            }) || undefined;
            if (!path || signal?.aborted || revision !== this.revision) {
                return false;
            }
            return await this._writeDocument(path, signal);
        }
        finally {
            this._saving = false;
            this._continueOpenFiles();
        }
    }

    /**
     * --- 两种保存入口共用写入，成功后才提交文件身份 ---
     * @param path 完整 ClickGo 标准路径（如 /storage/... 或 /mounted/...）
     * @param signal 代理取消信号
     * @returns 当前内容是否已保存
     */
    private async _writeDocument(path: string, signal?: AbortSignal): Promise<boolean> {
        const text = this.text;
        const encoding = this.encoding;
        const bom = this.bom;
        if (signal?.aborted) {
            return false;
        }
        const bytes = clickgo.tool.encodeText(text, { 'encoding': encoding, 'bom': bom });
        if (bytes === false) {
            await clickgo.form.dialog(this, 'The text cannot be saved without losing characters. Choose another encoding, such as UTF-8.');
            return false;
        }
        try {
            const saved = await clickgo.fs.putContent(this, path, new Blob([bytes]));
            if (!saved) {
                await clickgo.form.dialog(this, 'Unable to save the document. Please try again.');
                return false;
            }
        }
        catch {
            // --- 存储异常保留原文档状态，允许用户重试 ---
            await clickgo.form.dialog(this, 'Unable to save the document. Please try again.');
            return false;
        }
        if (this.file !== path) {
            ++this.revision;
        }
        this.file = path;
        this.title = `${path.slice(path.lastIndexOf('/') + 1)} - ClickGo Notepad`;
        // --- 已发生的写入不回滚，写入期间新增的编辑仍保留未保存状态 ---
        this.nosave = this.text !== text || this.encoding !== encoding || this.bom !== bom;
        return !this.nosave;
    }

    /**
     * --- 打开框架内置的 AI 接入说明窗体 ---
     * @returns 说明窗体关闭后完成
     */
    public async aiAccess(): Promise<void> {
        if (this.commandDisabledReason !== true) {
            return;
        }
        await clickgo.command.showAgentGuide(this);
    }

    /**
     * --- 更新自动换行并持久化，不影响文档正文或未保存状态 ---
     * @param enabled 是否开启自动换行
     * @returns 无
     */
    public setWordWrap(enabled: boolean): void {
        this.wordWrap = enabled;
        void Promise.resolve(clickgo.storage?.set(this, 'wordWrap', enabled ? 1 : 0)).catch((): void => {});
    }

    /**
     * --- 通过与代理共用的入口切换换行 ---
     * @param event 菜单操作事件
     * @returns 更新显示
     */
    public async toggleWordWrap(event: clickgo.control.IMenulistItemCheckEvent): Promise<void> {
        event.preventDefault();
        await clickgo.command.execute(this, 'editor.wordWrap', { 'enabled': !this.wordWrap });
    }

    /**
     * --- 更新状态栏显示并持久化，不影响文档正文或未保存状态 ---
     * @param enabled 是否显示状态栏
     * @returns 无
     */
    public setStatusBar(enabled: boolean): void {
        this.showStatusBar = enabled;
        void Promise.resolve(clickgo.storage?.set(this, 'statusBar', enabled ? 1 : 0)).catch((): void => {});
    }

    /**
     * --- 通过与代理共用的入口切换状态栏 ---
     * @param event 菜单操作事件
     * @returns 更新显示
     */
    public async toggleStatusBar(event: clickgo.control.IMenulistItemCheckEvent): Promise<void> {
        event.preventDefault();
        await clickgo.command.execute(this, 'editor.statusBar', { 'enabled': !this.showStatusBar });
    }

    /**
     * --- 更新编辑器行间距并持久化，不影响文档正文或未保存状态 ---
     * @param value 目标行间距
     * @returns 无
     */
    public setLineHeight(value: lCommand.TLineHeight): void {
        this.lineHeight = value;
        void Promise.resolve(clickgo.storage?.set(this, 'lineHeight', value)).catch((): void => {});
    }

    /**
     * --- 通过与代理共用的入口切换行间距 ---
     * @param event 菜单单选事件
     * @returns 更新显示
     */
    public async selectLineHeight(event: clickgo.control.IMenulistItemCheckEvent): Promise<void> {
        event.preventDefault();
        const label = event.detail.label;
        if (typeof label !== 'string' || !(lCommand.lineHeights as readonly string[]).includes(label)) {
            return;
        }
        await clickgo.command.execute(this, 'editor.lineHeight', { 'value': label });
    }

    /**
     * --- 更新编辑器字号并持久化，不影响文档正文或未保存状态 ---
     * @param value 目标字号（px）
     * @returns 无
     */
    public setFontSize(value: lCommand.TFontSize): void {
        this.fontSize = value;
        void Promise.resolve(clickgo.storage?.set(this, 'fontSize', value)).catch((): void => {});
    }

    /**
     * --- 通过与代理共用的入口切换字号 ---
     * @param event 菜单单选事件
     * @returns 更新显示
     */
    public async selectFontSize(event: clickgo.control.IMenulistItemCheckEvent): Promise<void> {
        event.preventDefault();
        const label = event.detail.label;
        if (typeof label !== 'string' || !(lCommand.fontSizes as readonly string[]).includes(label)) {
            return;
        }
        await clickgo.command.execute(this, 'editor.fontSize', { 'value': label });
    }

    /**
     * --- 更新编辑器字体并持久化，不影响文档正文或未保存状态 ---
     * @param value 目标字体
     * @returns 无
     */
    public setFontFamily(value: lCommand.TFontFamily): void {
        this.fontFamily = value;
        void Promise.resolve(clickgo.storage?.set(this, 'fontFamily', value)).catch((): void => {});
    }

    /**
     * --- 通过与代理共用的入口切换字体 ---
     * @param event 菜单单选事件
     * @returns 更新显示
     */
    public async selectFontFamily(event: clickgo.control.IMenulistItemCheckEvent): Promise<void> {
        event.preventDefault();
        const label = event.detail.label;
        if (typeof label !== 'string' || !(lCommand.fontFamilies as readonly string[]).includes(label)) {
            return;
        }
        await clickgo.command.execute(this, 'editor.fontFamily', { 'value': label });
    }

    /**
     * --- 更新主题模式并立即应用，同时持久化 ---
     * @param value 目标主题模式
     * @returns 无
     */
    public setTheme(value: lCommand.TThemeMode): void {
        this.theme = value;
        void Promise.resolve(clickgo.storage?.set(this, 'theme', value)).catch((): void => {});
        this._applyTheme();
    }

    /**
     * --- 通过与代理共用的入口切换主题 ---
     * @param event 菜单单选事件
     * @returns 更新显示
     */
    public async selectTheme(event: clickgo.control.IMenulistItemCheckEvent): Promise<void> {
        event.preventDefault();
        const label = event.detail.label;
        if (typeof label !== 'string' || !(lCommand.themeModes as readonly string[]).includes(label)) {
            return;
        }
        await clickgo.command.execute(this, 'editor.theme', { 'value': label });
    }

    /**
     * --- 从宿主持久存储异步恢复视图偏好，不触发文档未保存状态 ---
     * @returns 无
     */
    private async _restoreViewPreferences(): Promise<void> {
        if (!clickgo.storage?.get) {
            return;
        }
        const [
            savedWordWrap,
            savedStatusBar,
            savedLineHeight,
            savedFontSize,
            savedFontFamily,
            savedTheme,
        ] = await Promise.all([
            clickgo.storage.get(this, 'wordWrap'),
            clickgo.storage.get(this, 'statusBar'),
            clickgo.storage.get(this, 'lineHeight'),
            clickgo.storage.get(this, 'fontSize'),
            clickgo.storage.get(this, 'fontFamily'),
            clickgo.storage.get(this, 'theme'),
        ]);
        if (savedWordWrap === 0 || savedWordWrap === 1) {
            this.wordWrap = savedWordWrap === 1;
        }
        if (savedStatusBar === 0 || savedStatusBar === 1) {
            this.showStatusBar = savedStatusBar === 1;
        }
        if (typeof savedLineHeight === 'string' && (lCommand.lineHeights as readonly string[]).includes(savedLineHeight)) {
            this.lineHeight = savedLineHeight as lCommand.TLineHeight;
        }
        if (typeof savedFontSize === 'string' && (lCommand.fontSizes as readonly string[]).includes(savedFontSize)) {
            this.fontSize = savedFontSize as lCommand.TFontSize;
        }
        if (typeof savedFontFamily === 'string' && (lCommand.fontFamilies as readonly string[]).includes(savedFontFamily)) {
            this.fontFamily = savedFontFamily as lCommand.TFontFamily;
        }
        if (typeof savedTheme === 'string' && (lCommand.themeModes as readonly string[]).includes(savedTheme)) {
            this.theme = savedTheme as lCommand.TThemeMode;
        }
    }

    /**
     * --- 按当前主题模式应用主题：独立宿主随系统切换 software-*，WebOS 下 system 直接继承桌面主题 ---
     * @returns 无
     */
    private _applyTheme(): void {
        if (!clickgo.theme?.applyMode) {
            return;
        }
        clickgo.theme.applyMode(this, this.theme, {
            'light': '/clickgo/theme/software-light',
            'dark': '/clickgo/theme/software-dark',
        }).catch((): void => {
            return;
        });
    }

    public onClose(event: clickgo.control.IFormCloseEvent): void {
        // --- 更新安装前已经完成保存检查，不能阻断更新器退出 ---
        if (this.installingUpdate) {
            return;
        }
        event.preventDefault();
        this.exit().catch(() => {});
    }

    public async exit(): Promise<void> {
        if (this.installingUpdate || this.closing || this._saving || this.openingFiles) {
            return;
        }
        this.closing = true;
        let closed = false;
        try {
            if (this.nosave && (this.text || this.file)) {
                const answer = await clickgo.form.confirm(this, {
                    'content': 'Save changes before closing? Choose No to discard changes.',
                    'cancel': true,
                });
                if ((answer === 0) || ((answer === true) && !(await this.save()))) {
                    return;
                }
            }
            this.close();
            closed = true;
        }
        finally {
            if (!closed) {
                this.closing = false;
            }
        }
    }

    /**
     * --- 选择重新打开或转换编码，忙碌期间暂存 Native 文件请求 ---
     * @returns 操作完成或取消
     */
    public async encodingSettings(): Promise<void> {
        if (this.commandDisabledReason !== true) {
            return;
        }
        this.openingFiles = true;
        try {
            const choice = await this._chooseEncoding('manage');
            if (choice === null) {
                return;
            }
            this.openingFiles = false;
            if (choice.action === 'reopen') {
                await clickgo.command.execute(this, 'document.open', {
                    'expectedRevision': this.revision, 'path': this.file, 'encoding': choice.encoding,
                });
            }
            else {
                await clickgo.command.execute(this, 'document.encoding', {
                    'expectedRevision': this.revision, 'encoding': choice.encoding, 'bom': choice.bom,
                });
            }
        }
        finally {
            this.openingFiles = false;
            this._continueOpenFiles();
        }
    }

    /**
     * --- 更改待保存编码，不写文件；仅实际变更时标记未保存 ---
     * @param encoding 目标编码
     * @param bom 是否写入 BOM，GB18030 不支持
     * @returns 是否接受转换；忙碌或无法无损编码时为 false
     */
    public async setEncoding(encoding: clickgo.tool.TTextEncoding, bom: boolean): Promise<boolean> {
        if (this.commandDisabledReason !== true) {
            return false;
        }
        if (encoding === this.encoding && bom === this.bom) {
            return true;
        }
        if (clickgo.tool.encodeText(this.text, { 'encoding': encoding, 'bom': bom }) === false) {
            await clickgo.form.dialog(this, 'The text cannot be represented in this encoding. The current encoding has been kept.');
            return false;
        }
        this.encoding = encoding;
        this.bom = bom;
        ++this.revision;
        this.nosave = true;
        return true;
    }

    /**
     * --- 使用原生模态窗体选择编码及操作 ---
     * @param mode 打开解码或管理当前文档
     * @returns 显式选择；取消为 null
     */
    private async _chooseEncoding(mode: 'open' | 'manage'): Promise<IEncodingChoice | null> {
        this.loading = true;
        let form: encodingFrm;
        try {
            form = await clickgo.form.create(this, encodingFrm, {
                'encoding': mode === 'open' ? 'gb18030' : this.encoding,
                'bom': mode === 'open' ? false : this.bom,
                'mode': mode, 'reopen': !!this.file,
            });
        }
        finally {
            this.loading = false;
        }
        await form.showDialog();
        return form.result;
    }

    /**
     * --- 显示当前应用包配置中的名称和版本 ---
     * @returns 对话框关闭；任务已退出时不显示
     */
    public async about(): Promise<void> {
        const app = clickgo.task.get(this);
        if (app === null) {
            return;
        }
        await clickgo.form.dialog(this, clickgo.tool.escapeHTML(`${app.name} ${app.version}`));
    }

    /**
     * --- 在不阻塞当前交互的情况下继续处理外部文件队列 ---
     * @returns 无
     */
    private _continueOpenFiles(): void {
        if (this.access['openFiles'].length === 0) {
            return;
        }
        this._openPendingFiles().catch((): void => {
            return;
        });
    }

    /**
     * --- 确认替换当前文档，避免文件关联或拖入覆盖未保存内容 ---
     * @param operation 替换文档的操作
     * @param signal 代理取消信号
     * @returns 是否可继续替换文档
     */
    private async _confirmOpenFile(operation = 'opening another file', signal?: AbortSignal): Promise<boolean> {
        if (!this.nosave || (!this.text && !this.file)) {
            return true;
        }
        const action = await clickgo.form.dialog(this, {
            'title': 'Unsaved Changes',
            'content': `Save changes before ${operation}?`,
            'buttons': ['Cancel', 'Discard', 'Save'],
        });
        if (signal?.aborted) {
            return false;
        }
        if (action === 'Save') {
            return this.save(signal);
        }
        return action === 'Discard';
    }

    /**
     * --- 读取指定文件并替换当前文档 ---
     * @param file 完整 ClickGo 标准路径（如 /storage/... 或 /mounted/...）
     * @param signal 代理取消信号
     * @param encoding 显式解码；省略时识别 BOM/严格 UTF-8，失败后让用户选择
     * @returns 是否已完成打开
     */
    private async _openFile(file: string, signal?: AbortSignal, encoding?: clickgo.tool.TTextEncoding): Promise<boolean> {
        if (this.installingUpdate || this.closing || signal?.aborted) {
            return false;
        }
        if (!await this._confirmOpenFile('opening another file', signal) || signal?.aborted) {
            return false;
        }
        const content = await clickgo.fs.getContent(this, file);
        if (content === null || typeof content === 'string') {
            await clickgo.form.dialog(this, 'Unable to open the document. Please check that the file is still available.');
            return false;
        }
        const bytes = await content.arrayBuffer();
        let decoded = clickgo.tool.decodeText(bytes, encoding);
        if (decoded === false && encoding === undefined && !signal?.aborted) {
            const choice = await this._chooseEncoding('open');
            if (choice === null || signal?.aborted) {
                return false;
            }
            decoded = clickgo.tool.decodeText(bytes, choice.encoding);
        }
        if (decoded === false) {
            await clickgo.form.dialog(this, 'The file is not valid in the selected encoding. The current document has been kept.');
            return false;
        }
        if (this.installingUpdate || this.closing || signal?.aborted) {
            return false;
        }
        ++this.revision;
        this.nosave = false;
        this.file = file;
        this.encoding = decoded.encoding;
        this.bom = decoded.bom;
        this.text = decoded.text;
        this._observedText = decoded.text;
        this.selectionStart = 0;
        this.selectionEnd = 0;
        this.title = this.file.slice(this.file.lastIndexOf('/') + 1) + ' - ClickGo Notepad';
        return true;
    }

}
