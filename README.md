# ClickGo Notepad

A lightweight text editor for web and desktop, showcasing the [ClickGo](https://github.com/maiyun/clickgo) and [ClickGo Native](https://github.com/maiyun/clickgo-native) framework series.

<p align="center"><img src="doc/form.png" alt="ClickGo Notepad"></p>

Install [ClickGo Compiler](https://github.com/maiyun/clickgo-compiler) globally first:

```sh
npm install -g clickgo-compiler
```

## Run

Install dependencies, compile TypeScript, and run the desktop app:

```sh
npm install
npm run build
clickgo --run .
```

To use the China download mirror for the desktop shell:

```sh
clickgo --run . --mirror cn
```

## Build

Package desktop installers for the current platform (or target platforms):

```sh
# Package for the current host platform
clickgo --native .

# Cross-package for specific platforms and formats
clickgo --native . --platform linux --arch x64 --format deb,tar.gz,appimage
clickgo --native . --platform win --arch x64 --format zip,nsis
clickgo --native . --platform mac --arch arm64 --format dmg,zip
```

Add `--mirror cn` to use the China download mirror.

## Opening files

In desktop builds, opening a local text-based file such as `.txt` or `.json` through the system, opening another file while Notepad is already running, and dropping a file onto the window all open the file in the existing editor. The file picker also provides an **All Files** option for source code and other plain-text formats. Replacing an edited document always asks whether to save, discard, or cancel. **Save As** uses `Ctrl+Shift+S`; `Ctrl+A` remains available for selecting all text.

## Update checks

Select **View → Check for Updates** (`Ctrl+U`) to check manually. When an update is available, choose **Download**, then **Restart and Install**. Unsaved documents must be saved before installation. Choose **Later** to continue working; check again to install an already downloaded update. Configure `update` in [web/manifest.json](./web/manifest.json) to enable software updates for your release channel.

## AI access

Open **View → AI Access** and copy the guide to your AI client to read, edit, open, and save documents. Web supports JavaScript and WebMCP where available; desktop also supports local Streamable HTTP MCP, stdio, and CLI. The client discovers commands and their parameters after connecting.

For HTTP, select **Show HTTP connection settings**. Keep the token private and obtain fresh settings after restarting.

## License

This project is published under the [AGPL-3.0](./LICENSE) license.
