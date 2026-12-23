import * as clickgo from 'clickgo';
import encodingFrm from './encoding/encoding';
import * as lCommand from '../lib/command';
import * as lText from '../lib/text';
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
    title = 'New file - ClickGo Notepad';
    access = {
        'openFiles': [],
        'stopThemeWatch': null,
    };
    encoding = 'utf-8';
    bom = false;
    get encodingLabel() {
        if (this.encoding === 'utf-8') {
            return this.bom ? 'UTF-8 BOM' : 'UTF-8';
        }
        if (this.encoding === 'gb18030') {
            return 'GB18030';
        }
        const label = this.encoding === 'utf-16le' ? 'UTF-16 LE' : 'UTF-16 BE';
        return this.bom ? label : `${label} (no BOM)`;
    }
    nosave = false;
    file = '';
    text = '';
    _observedText = '';
    selectionStart = 0;
    selectionEnd = 0;
    wordWrap = true;
    showStatusBar = true;
    lineHeight = '1.4';
    fontSize = '13';
    fontFamily = 'system';
    theme = 'system';
    get editorStyle() {
        return {
            'line-height': this.lineHeight,
            'font-size': `${this.fontSize}px`,
            'font-family': this.fontFamily === 'mono' ? 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace' : 'inherit',
        };
    }
    checkingUpdate = false;
    updateStatus = '';
    installingUpdate = false;
    _saving = false;
    openingFiles = false;
    revision = 0;
    closing = false;
    get commandDisabledReason() {
        if (this.installingUpdate || this.closing) {
            return 'The document is closing or an update is being installed.';
        }
        if (this._saving || this.openingFiles || this.loading) {
            return 'A document operation is in progress.';
        }
        return true;
    }
    get characterCount() {
        return lText.summarize(this.text).characterCount;
    }
    get lineCount() {
        return lText.summarize(this.text).lineCount;
    }
    get selectionCount() {
        return lText.countSelection(this.text, this.selectionStart, this.selectionEnd);
    }
    get cursorLine() {
        return lText.cursorPosition(this.text, this.selectionEnd).line;
    }
    get cursorColumn() {
        return lText.cursorPosition(this.text, this.selectionEnd).column;
    }
    get lineEnding() {
        return lText.summarize(this.text).lineEnding;
    }
    get documentStatus() {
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
    get documentStatusType() {
        if (this.updateStatus) {
            return 'cg';
        }
        return this.nosave ? 'warning' : 'primary';
    }
    get canCheckUpdates() {
        return clickgo.host?.can ? clickgo.host.can('update') : clickgo.isNative();
    }
    async onMounted() {
        lCommand.register(this);
        await this._restoreViewPreferences();
        if (clickgo.modules?.vue?.watch && clickgo.dom?.is) {
            this.access['stopThemeWatch'] = clickgo.modules.vue.watch(() => clickgo.dom.is.dark, () => {
                if (this.theme === 'system') {
                    this._applyTheme();
                }
            });
        }
        this._continueOpenFiles();
        if (!this.canCheckUpdates) {
            return;
        }
        clickgo.system.update.onState(this, (state) => {
            if (state.status === 'downloading' && this.checkingUpdate) {
                this.updateStatus = state.progress ? `Downloading update… ${Math.floor(state.progress.percent)}%` : 'Downloading update…';
            }
            if (state.errorCode === 'install-failed') {
                void this._updateInstallFailed();
            }
        });
        this.checkUpdates(true).catch(() => {
            return;
        });
    }
    onBeforeUnmount() {
        this.access['stopThemeWatch']?.();
        this.access['stopThemeWatch'] = null;
    }
    onOpenFiles(paths) {
        const file = paths[0];
        if (!file || this.access['openFiles'].includes(file)) {
            return;
        }
        this.access['openFiles'].push(file);
        this._continueOpenFiles();
    }
    async checkUpdates(automatic = false) {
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
            let message;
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
    async _installDownloadedUpdate() {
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
    async _updateInstallFailed() {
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
    onInput() {
        if (this.text === this._observedText) {
            return;
        }
        this._observedText = this.text;
        ++this.revision;
        this.nosave = true;
    }
    editDocument(start, end, text) {
        const next = this.text.slice(0, start) + text + this.text.slice(end);
        if (next !== this.text) {
            this.text = next;
            this.onInput();
        }
        this.selectionStart = start + text.length;
        this.selectionEnd = this.selectionStart;
    }
    toNew() {
        return clickgo.command.execute(this, 'document.new', { 'expectedRevision': this.revision });
    }
    async newDocument(signal) {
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
    open() {
        return clickgo.command.execute(this, 'document.open', { 'expectedRevision': this.revision });
    }
    async openDocument(path, signal, encoding) {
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
    async _openPendingFiles() {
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
    saveCommand() {
        return clickgo.command.execute(this, 'document.save', { 'expectedRevision': this.revision });
    }
    saveAs() {
        return clickgo.command.execute(this, 'document.saveAs', { 'expectedRevision': this.revision });
    }
    async save(signal) {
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
    async saveDocumentAs(path, signal) {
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
    async _writeDocument(path, signal) {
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
            await clickgo.form.dialog(this, 'Unable to save the document. Please try again.');
            return false;
        }
        if (this.file !== path) {
            ++this.revision;
        }
        this.file = path;
        this.title = `${path.slice(path.lastIndexOf('/') + 1)} - ClickGo Notepad`;
        this.nosave = this.text !== text || this.encoding !== encoding || this.bom !== bom;
        return !this.nosave;
    }
    async aiAccess() {
        if (this.commandDisabledReason !== true) {
            return;
        }
        await clickgo.command.showAgentGuide(this);
    }
    setWordWrap(enabled) {
        this.wordWrap = enabled;
        void Promise.resolve(clickgo.storage?.set(this, 'wordWrap', enabled ? 1 : 0)).catch(() => { });
    }
    async toggleWordWrap(event) {
        event.preventDefault();
        await clickgo.command.execute(this, 'editor.wordWrap', { 'enabled': !this.wordWrap });
    }
    setStatusBar(enabled) {
        this.showStatusBar = enabled;
        void Promise.resolve(clickgo.storage?.set(this, 'statusBar', enabled ? 1 : 0)).catch(() => { });
    }
    async toggleStatusBar(event) {
        event.preventDefault();
        await clickgo.command.execute(this, 'editor.statusBar', { 'enabled': !this.showStatusBar });
    }
    setLineHeight(value) {
        this.lineHeight = value;
        void Promise.resolve(clickgo.storage?.set(this, 'lineHeight', value)).catch(() => { });
    }
    async selectLineHeight(event) {
        event.preventDefault();
        const label = event.detail.label;
        if (typeof label !== 'string' || !lCommand.lineHeights.includes(label)) {
            return;
        }
        await clickgo.command.execute(this, 'editor.lineHeight', { 'value': label });
    }
    setFontSize(value) {
        this.fontSize = value;
        void Promise.resolve(clickgo.storage?.set(this, 'fontSize', value)).catch(() => { });
    }
    async selectFontSize(event) {
        event.preventDefault();
        const label = event.detail.label;
        if (typeof label !== 'string' || !lCommand.fontSizes.includes(label)) {
            return;
        }
        await clickgo.command.execute(this, 'editor.fontSize', { 'value': label });
    }
    setFontFamily(value) {
        this.fontFamily = value;
        void Promise.resolve(clickgo.storage?.set(this, 'fontFamily', value)).catch(() => { });
    }
    async selectFontFamily(event) {
        event.preventDefault();
        const label = event.detail.label;
        if (typeof label !== 'string' || !lCommand.fontFamilies.includes(label)) {
            return;
        }
        await clickgo.command.execute(this, 'editor.fontFamily', { 'value': label });
    }
    setTheme(value) {
        this.theme = value;
        void Promise.resolve(clickgo.storage?.set(this, 'theme', value)).catch(() => { });
        this._applyTheme();
    }
    async selectTheme(event) {
        event.preventDefault();
        const label = event.detail.label;
        if (typeof label !== 'string' || !lCommand.themeModes.includes(label)) {
            return;
        }
        await clickgo.command.execute(this, 'editor.theme', { 'value': label });
    }
    async _restoreViewPreferences() {
        if (!clickgo.storage?.get) {
            return;
        }
        const [savedWordWrap, savedStatusBar, savedLineHeight, savedFontSize, savedFontFamily, savedTheme,] = await Promise.all([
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
        if (typeof savedLineHeight === 'string' && lCommand.lineHeights.includes(savedLineHeight)) {
            this.lineHeight = savedLineHeight;
        }
        if (typeof savedFontSize === 'string' && lCommand.fontSizes.includes(savedFontSize)) {
            this.fontSize = savedFontSize;
        }
        if (typeof savedFontFamily === 'string' && lCommand.fontFamilies.includes(savedFontFamily)) {
            this.fontFamily = savedFontFamily;
        }
        if (typeof savedTheme === 'string' && lCommand.themeModes.includes(savedTheme)) {
            this.theme = savedTheme;
        }
    }
    _applyTheme() {
        if (!clickgo.theme?.applyMode) {
            return;
        }
        clickgo.theme.applyMode(this, this.theme, {
            'light': '/clickgo/theme/software-light',
            'dark': '/clickgo/theme/software-dark',
        }).catch(() => {
            return;
        });
    }
    onClose(event) {
        if (this.installingUpdate) {
            return;
        }
        event.preventDefault();
        this.exit().catch(() => { });
    }
    async exit() {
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
    async encodingSettings() {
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
    async setEncoding(encoding, bom) {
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
    async _chooseEncoding(mode) {
        this.loading = true;
        let form;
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
    async about() {
        const app = clickgo.task.get(this);
        if (app === null) {
            return;
        }
        await clickgo.form.dialog(this, clickgo.tool.escapeHTML(`${app.name} ${app.version}`));
    }
    _continueOpenFiles() {
        if (this.access['openFiles'].length === 0) {
            return;
        }
        this._openPendingFiles().catch(() => {
            return;
        });
    }
    async _confirmOpenFile(operation = 'opening another file', signal) {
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
    async _openFile(file, signal, encoding) {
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
