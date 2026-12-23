// Run after TypeScript compilation: node --experimental-vm-modules abox/test/commands.mjs
import assert from 'node:assert/strict';
import * as encodingApi from './encoding-api.mjs';
import * as textApi from '../../app/lib/text.js';
import { readFile } from 'node:fs/promises';
import { SourceTextModule, SyntheticModule } from 'node:vm';

const definitions = new Map();
let answer = 'Cancel';
let nativeEnvironment = false;
let updateResult = { status: 'disabled', currentVersion: '2.0.0' };
let updateFails = false;
let updatePromptStatus;
let installResult = { status: 'restarting', currentVersion: '2.0.0', version: '2.1.0' };
let installCalls = 0;
let chosenPath = '/storage/tmp/picked.txt';
let write = async () => true;
let pick = async () => chosenPath;
const dialogs = [];
const storageData = new Map();
const appliedThemes = [];
let systemDark = false;
const contents = { '/storage/tmp/source.txt': 'Opened text' };
const command = {
    success: data => ({ ok: true, data }),
    failure: (code, message) => ({ ok: false, error: { code, message } }),
    register: (_form, definition) => { definitions.set(definition.name, definition); return true; },
    execute: async (_form, name, args = {}) => {
        const definition = definitions.get(name);
        const enabled = definition.enabled?.() ?? true;
        if (enabled !== true) {
            return command.failure('unavailable', enabled);
        }
        return definition.execute(args, { signal: new AbortController().signal });
    },
};
const clickgo = new SyntheticModule(['form', 'native', 'system', 'fs', 'host', 'command', 'isNative', 'tool', 'storage', 'theme', 'dom'], function() {
    this.setExport('form', {
        AbstractForm: class { constructor() { this.formId = 'main'; this.loading = false; } },
        get: () => ({}),
        dialog: async (_current, options) => { dialogs.push(options); return await answer; },
    });
    this.setExport('native', { invoke: async () => [], on() {} });
    this.setExport('system', {
        update: {
            prompt: async (current, options = {}) => {
                const automatic = options.automatic === true;
                updatePromptStatus = options.onStatus;
                if (!automatic) {
                    options.onStatus?.({ status: 'checking', text: 'Checking for updates…', installing: false });
                }
                try {
                    if (!nativeEnvironment) {
                        if (!automatic) {
                            dialogs.push('Update checks disabled');
                        }
                        options.onStatus?.({ status: 'idle', text: '', installing: false });
                        return 'disabled';
                    }
                    if (updateFails) {
                        throw new Error('Update service unavailable');
                    }
                    const res = await updateResult;
                    if (!res) {
                        if (!automatic) {
                            dialogs.push('Unable to check for updates.');
                        }
                        options.onStatus?.({ status: 'idle', text: '', installing: false });
                        return 'error';
                    }
                    if (automatic && res.status !== 'available' && res.status !== 'downloaded') {
                        options.onStatus?.({ status: 'idle', text: '', installing: false });
                        return res.status;
                    }
                    if (res.status === 'downloaded' || res.status === 'available') {
                        const action = await answer;
                        dialogs.push({ title: 'Update Ready' });
                        if (action !== 'Restart and Install') {
                            options.onStatus?.({ status: 'idle', text: '', installing: false });
                            return 'cancelled';
                        }
                        if (options.beforeInstall && !await options.beforeInstall()) {
                            options.onStatus?.({ status: 'idle', text: '', installing: false });
                            return 'cancelled';
                        }
                        options.onStatus?.({ status: 'restarting', text: 'Restarting to apply update…', installing: true });
                        ++installCalls;
                        if (!installResult || installResult.status !== 'restarting') {
                            options.onStatus?.({ status: 'idle', text: '', installing: false });
                            dialogs.push('Unable to apply the update.');
                            return 'error';
                        }
                        return 'restarting';
                    }
                    dialogs.push({ title: 'Check for updates' });
                    options.onStatus?.({ status: 'idle', text: '', installing: false });
                    return res.status;
                }
                catch {
                    if (!automatic) {
                        dialogs.push('Unable to check for updates.');
                    }
                    options.onStatus?.({ status: 'idle', text: '', installing: false });
                    return 'error';
                }
            },
        },
    });
    this.setExport('host', {
        can: (cap) => {
            if (cap === 'update' || cap === 'fs.storage' || cap === 'dialog.open' || cap === 'dialog.save') {
                return nativeEnvironment;
            }
            return true;
        },
    });
    this.setExport('tool', { ...encodingApi, escapeHTML: text => text });
    this.setExport('fs', {
        openDialog: async () => [chosenPath],
        saveDialog: () => pick(),
        putContent: (...args) => write(...args),
        getContent: async (_form, path) => Object.hasOwn(contents, path) ? new Blob([contents[path]]) : null,
    });
    this.setExport('command', command);
    this.setExport('isNative', () => nativeEnvironment);
    this.setExport('storage', {
        get: async (_form, key) => storageData.has(key) ? storageData.get(key) : null,
        set: async (_form, key, value) => { storageData.set(key, value); return true; },
    });
    this.setExport('theme', {
        applyMode: async (_current, mode, targets) => {
            const dark = mode === 'dark' || (mode === 'system' && systemDark);
            appliedThemes.push({ mode, 'resolved': dark ? targets.dark : targets.light });
            return 1;
        },
    });
    this.setExport('dom', {
        is: { get dark() { return systemDark; } },
    });
});
const textModule = new SyntheticModule(Object.keys(textApi), function() {
    for (const [name, value] of Object.entries(textApi)) { this.setExport(name, value); }
});
const encoding = new SyntheticModule(['default'], function() { this.setExport('default', class {}); });
const registry = new SourceTextModule(await readFile(new URL('../../app/lib/command.js', import.meta.url), 'utf8'));
await registry.link(() => clickgo);
const main = new SourceTextModule(await readFile(new URL('../../app/form/main.js', import.meta.url), 'utf8'));
await main.link(name => name === 'clickgo' ? clickgo : name.endsWith('/text') ? textModule : name.endsWith('/command') ? registry : encoding);
await main.evaluate();
const form = new main.namespace.default();
await form.onMounted();
assert.equal(definitions.size, 14);
const run = (name, args) => command.execute(form, name, args);

let result = await run('document.read');
assert.equal(result.data.text, '');
assert.equal(result.data.unsaved, false);
assert.equal(result.data.wordWrap, true);
assert.equal(result.data.statusBar, true);
assert.equal(result.data.lineHeight, '1.4');
assert.equal(result.data.fontSize, '13');
assert.equal(result.data.fontFamily, 'system');
assert.equal(result.data.theme, 'system');
assert.equal(form.documentStatus, 'Ready');
result = await run('editor.wordWrap', { enabled: false });
assert.equal(result.ok, true);
assert.equal(form.wordWrap, false);
assert.equal(storageData.get('wordWrap'), 0);
result = await run('editor.statusBar', { enabled: false });
assert.equal(result.ok, true);
assert.equal(form.showStatusBar, false);
assert.equal(storageData.get('statusBar'), 0);
result = await run('editor.lineHeight', { value: '1.8' });
assert.equal(result.ok, true);
assert.equal(result.data.lineHeight, '1.8');
assert.equal(form.lineHeight, '1.8');
assert.equal(storageData.get('lineHeight'), '1.8');
result = await run('editor.fontSize', { value: '16' });
assert.equal(result.ok, true);
assert.equal(form.fontSize, '16');
assert.equal(form.editorStyle['font-size'], '16px');
assert.equal(storageData.get('fontSize'), '16');
result = await run('editor.fontFamily', { value: 'mono' });
assert.equal(result.ok, true);
assert.equal(form.fontFamily, 'mono');
assert.equal(form.editorStyle['font-family'].includes('monospace'), true);
assert.equal(storageData.get('fontFamily'), 'mono');
result = await run('editor.theme', { value: 'dark' });
assert.equal(result.ok, true);
assert.equal(form.theme, 'dark');
assert.equal(storageData.get('theme'), 'dark');
assert.deepEqual(appliedThemes.at(-1), { 'mode': 'dark', 'resolved': '/clickgo/theme/software-dark' });
assert.equal(form.nosave, false);
assert.equal(form.revision, 0, 'changing view preferences must not modify document revision');
let prevented = false;
await form.selectLineHeight({ preventDefault() { prevented = true; }, detail: { value: '1.8', label: '1.6' } });
assert.equal(prevented, true);
assert.equal(form.lineHeight, '1.6');
assert.equal(storageData.get('lineHeight'), '1.6');
await form.toggleStatusBar({ preventDefault() {}, detail: { value: false } });
assert.equal(form.showStatusBar, true);
assert.equal(storageData.get('statusBar'), 1);
systemDark = false;
await form.selectTheme({ preventDefault() {}, detail: { value: 'dark', label: 'system' } });
assert.equal(form.theme, 'system');
assert.deepEqual(appliedThemes.at(-1), { 'mode': 'system', 'resolved': '/clickgo/theme/software-light' });
const restored = new main.namespace.default();
await restored.onMounted();
assert.equal(restored.wordWrap, false, 'saved wordWrap restores on mount');
assert.equal(restored.showStatusBar, true, 'saved statusBar restores on mount');
assert.equal(restored.lineHeight, '1.6', 'saved line spacing restores on mount');
assert.equal(restored.fontSize, '16', 'saved fontSize restores on mount');
assert.equal(restored.fontFamily, 'mono', 'saved fontFamily restores on mount');
assert.equal(restored.theme, 'system', 'saved theme restores on mount');
await run('editor.wordWrap', { enabled: true });
await run('editor.lineHeight', { value: '1.4' });
await run('editor.fontSize', { value: '13' });
await run('editor.fontFamily', { value: 'system' });
form.onInput();
assert.equal(form.revision, 0, 'unchanged input must not invalidate a snapshot');
assert.equal(form.nosave, false);
const snapshot = current => ({ text: current.text, file: current.file, revision: current.revision,
    unsaved: current.nosave, start: current.selectionStart, end: current.selectionEnd });
async function checkUpdateUnchanged(current, automatic = false) {
    const before = snapshot(current);
    await current.checkUpdates(automatic);
    assert.deepEqual(snapshot(current), before, 'update checks and dialogs never edit the document');
    assert.equal(current.checkingUpdate, false);
    assert.equal(current.updateStatus, '');
}
await checkUpdateUnchanged(form); // Browser-only message.
nativeEnvironment = true;
for (const status of ['disabled', 'up-to-date', 'error', 'available']) {
    updateResult = { status, currentVersion: '2.0.0', version: '2.1.0' };
    answer = 'Later';
    await checkUpdateUnchanged(form);
}
updateResult = undefined;
await checkUpdateUnchanged(form);
updateFails = true;
await checkUpdateUnchanged(form);
updateFails = false;
updateResult = { status: 'up-to-date', currentVersion: '2.0.0' };
const automaticDialogs = dialogs.length;
await checkUpdateUnchanged(form, true);
assert.equal(dialogs.length, automaticDialogs, 'automatic checks do not open a no-update dialog');
await form.onMounted();
await new Promise(resolve => setImmediate(resolve));
updateResult = { status: 'downloaded', currentVersion: '2.0.0', version: '2.1.0' };
answer = 'Later'; await checkUpdateUnchanged(form);
assert.equal(installCalls, 0, 'installation requires confirmation');
answer = 'Restart and Install';
const beforeInstall = snapshot(form);
await form.checkUpdates();
assert.equal(form.installingUpdate, true);
assert.equal(installCalls, 1);
assert.deepEqual(snapshot(form), beforeInstall);
const failedDialogs = dialogs.length;
updatePromptStatus?.({ status: 'idle', text: '', installing: false });
assert.equal(form.installingUpdate, false); assert.equal(form.checkingUpdate, false); assert.equal(form.updateStatus, '');
assert.equal(dialogs.length, failedDialogs);
installResult = { status: 'error', errorCode: 'install-failed', currentVersion: '2.0.0' };
await form.checkUpdates(); assert.equal(form.installingUpdate, false); assert.equal(form.updateStatus, '');
nativeEnvironment = false;
answer = 'Cancel';
assert.equal((await run('document.open', { expectedRevision: 0, path: '/storage/tmp/source.txt' })).error.code, 'unavailable');
result = await run('document.replace', { expectedRevision: 0, text: 'A🌍\nB' });
assert.equal(result.data.revision, 1);
assert.equal(form.nosave, true);
assert.equal(form.selectionEnd, 5);
assert.equal((await run('document.replace', { expectedRevision: 0, text: 'lost' })).error.code, 'document-changed');
assert.equal((await run('document.edit', { expectedRevision: 1, start: 2, end: 99, text: '' })).error.code, 'invalid-range');
result = await run('document.read', { offset: 1, length: 2 });
assert.equal(result.data.text, '🌍');
assert.equal(result.data.nextOffset, 3);
result = await run('document.edit', { expectedRevision: 1, start: 5, end: 5, text: 'C' });
assert.equal(form.text, 'A🌍\nBC');
const editedRevision = form.revision;
await run('document.replace', { expectedRevision: editedRevision, text: form.text });
assert.equal(form.revision, editedRevision, 'no-op edit keeps its revision');
await form.toNew();
assert.equal(form.text, 'A🌍\nBC', 'cancelled new preserves text');
answer = 'Discard';
await form.toNew();
assert.equal(form.text, '');
assert.equal(form.revision, editedRevision + 1);
assert.equal(form.nosave, false, 'new empty document has no unsaved edits');
form.onInput();
assert.equal(form.revision, editedRevision + 1, 'resetting the input control does not count as an edit');

nativeEnvironment = true;
assert.equal(await form.save(), true, 'pristine unnamed document can still be saved as an empty file');
assert.equal(form.file, chosenPath);
assert.equal(form.nosave, false);
await form.newDocument();
assert.equal(form.file, '');
assert.equal(form.nosave, false);
form.text = 'To save';
form.onInput();
const beforeSave = form.revision;
write = async () => false;
await run('document.saveAs', { expectedRevision: beforeSave, path: '/storage/tmp/new.txt' });
assert.equal(form.file, '', 'failed write keeps original file identity');
assert.equal(form.nosave, true);
write = async () => true;
result = await run('document.saveAs', { expectedRevision: beforeSave, path: '/storage/tmp/new.txt' });
assert.equal(result.ok, true);
assert.equal(form.file, '/storage/tmp/new.txt');
assert.equal(form.nosave, false);
// New edits during a pending write remain dirty; commands sharing that document are unavailable.
form.text = 'Snapshot';
form.onInput();
let finishWrite;
write = () => new Promise(resolve => { finishWrite = resolve; });
const saving = run('document.save', { expectedRevision: form.revision });
assert.equal((await run('document.replace', { expectedRevision: form.revision, text: 'busy' })).error.code, 'unavailable');
form.text = 'Newer user edit';
form.onInput();
finishWrite(true);
assert.equal((await saving).ok, false);
assert.equal(form.text, 'Newer user edit');
assert.equal(form.nosave, true);
write = async () => true;
// Cancelling while the picker is open must prevent writing.
const controller = new AbortController();
let finishPick;
pick = () => new Promise(resolve => { finishPick = resolve; });
let writes = 0;
write = async () => { ++writes; return true; };
const cancelled = form.saveDocumentAs(undefined, controller.signal);
controller.abort();
finishPick('/storage/tmp/cancelled.txt');
assert.equal(await cancelled, false);
assert.equal(writes, 0);
assert.equal(form.file, '/storage/tmp/new.txt');
// Editing during path selection also prevents writing an unapproved newer revision.
const choosing = form.saveDocumentAs();
form.text = 'Changed while choosing';
form.onInput();
finishPick('/storage/tmp/changed.txt');
assert.equal(await choosing, false);
assert.equal(writes, 0);
// Cancelling after an unsaved confirmation cannot trigger its Save action.
let finishDialog;
answer = new Promise(resolve => { finishDialog = resolve; });
const openController = new AbortController();
const opening = form.openDocument('/storage/tmp/source.txt', openController.signal);
openController.abort();
finishDialog('Save');
assert.equal(await opening, false);
contents['/storage/tmp/empty.txt'] = '';
const openedEmpty = new main.namespace.default();
assert.equal(await openedEmpty.openDocument('/storage/tmp/empty.txt'), true);
assert.equal(openedEmpty.nosave, false);
const loadedRevision = openedEmpty.revision;
openedEmpty.onInput();
assert.equal(openedEmpty.revision, loadedRevision, 'model synchronization after opening is not an edit');
await checkUpdateUnchanged(openedEmpty);
let finishCheck;
updateResult = new Promise(resolve => { finishCheck = resolve; });
const checking = openedEmpty.checkUpdates();
openedEmpty.text = 'Edited while checking';
openedEmpty.onInput();
const duringCheck = snapshot(openedEmpty);
finishCheck({ status: 'up-to-date', currentVersion: '2.0.0' });
await checking;
assert.deepEqual(snapshot(openedEmpty), duringCheck, 'checking does not clear edits made during the request');
assert.equal(openedEmpty.documentStatus, 'Unsaved');
openedEmpty.text = 'x';
openedEmpty.onInput();
openedEmpty.text = '';
openedEmpty.onInput();
assert.equal(openedEmpty.nosave, true, 'clearing an opened file still requires saving');
await checkUpdateUnchanged(openedEmpty);
assert.equal(writes, 0);
assert.equal(form.openingFiles, false);

console.log('Notepad command paging, revisions, unsaved confirmation, save failure, concurrent editing and cancellation checks passed.');
