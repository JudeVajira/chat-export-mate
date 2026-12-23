# ChatExportMate

ChatExportMate is a local-first desktop companion for [`ReagentX/imessage-exporter`](https://github.com/ReagentX/imessage-exporter). It helps users install, configure, run, update, and troubleshoot the upstream exporter through a guided desktop UI. Its Spenlio-compatible CSV mode is an app-owned feature inspired by the upstream project and uses ReagentX libraries to read local Messages database fields safely.

ChatExportMate is intended only as a desktop app. This repository does not target a hosted web app or a mobile app.

## Status

ChatExportMate is currently an experimental alpha project. It is public so the desktop companion can be tested and improved, but it is not stable release software yet.

The app is a short wizard built with Tauri, React, TypeScript and Rust. Windows development needs no Messages database or iPhone backup: the interface tests use a fake desktop with invented data.

## Alpha Downloads

Windows x64 alpha builds are published from the GitHub **Releases** page when an alpha release is tagged. Each public alpha release includes:

- **ChatExportMate installer**: runs the unsigned `-setup.exe` installer and adds normal Windows install integration.
- **ChatExportMate portable app**: extract the ZIP and run `ChatExportMate.exe` without installing. It does not create Start Menu entries, desktop shortcuts, or an uninstaller.
- **Spenlio SMS Exporter installer**: runs the unsigned `-setup.exe` installer for the focused Spenlio CSV edition.
- **Spenlio SMS Exporter portable app**: extract the ZIP and run `SpenlioSmsExporter.exe`. This edition is focused on local iPhone backup to Spenlio-compatible finance CSV export.

Release notes are generated during the release workflow. They include an alpha warning, download guidance, recent commit subjects, and GitHub's generated changelog when pull request metadata is available.

To download the latest public alpha:

1. Open the repository **Releases** page.
2. Choose the newest prerelease.
3. Download either the installer `.exe` or the portable `.zip` for the edition you want to test.
4. For portable builds, extract the ZIP into a normal folder before running the `.exe`; do not run the app from inside Windows' ZIP/compressed-folder view.

To test a branch build before it is promoted to a public release:

1. Open the repository **Actions** tab.
2. Choose the latest **Desktop alpha build** run for the branch you want to test.
3. Download one of the short-lived workflow artifacts for ChatExportMate or Spenlio SMS Exporter.
4. Extract the artifact. For portable builds, also extract the portable ZIP contents into a normal folder before running the `.exe`; do not run the app from inside Windows' ZIP/compressed-folder view.
5. For installer builds, run the `-setup.exe` installer. For portable builds, run `ChatExportMate.exe` or `SpenlioSmsExporter.exe` from the extracted folder.

These alpha builds are unsigned and experimental. Windows may show an unknown-publisher warning. Review the source and build logs before installing or running a portable build from a public run.

The portable app avoids system installation, but it still stores app data, preferences, and logs in the normal local app data directory for that edition. ChatExportMate also stores managed `imessage-exporter` binaries there when needed. If a portable build detects that it was launched from a temporary compressed-folder location, it shows an in-app warning to extract the portable ZIP first.

## Spenlio SMS Exporter Edition

The Spenlio SMS Exporter edition is built from this same codebase as a focused alpha portable app. It asks for an iPhone backup, dates and a folder, skips the format question, offers one CSV or one per sender on the last step, and keeps the normal output to finance/business sender rows with `sender`, `received_at`, `message_id`, and `message` columns.

Use the Spenlio edition when the goal is to create a Spenlio-compatible SMS CSV from a local iPhone backup. Use the general ChatExportMate build when you need HTML/Text export, transcript-line CSV, upstream diagnostics, or broader `imessage-exporter` setup and troubleshooting.

## Prerequisites

- Node.js 24 or newer
- pnpm 11 or newer
- Rust and Cargo for full Tauri desktop development
- Tauri OS prerequisites for your platform: <https://tauri.app/start/prerequisites/>

Rust is required for `pnpm tauri dev` and desktop builds. The frontend build, unit tests and interface tests run without it. The interface tests use the Microsoft Edge that comes with Windows.

On Windows, install Rust with `rustup` and run full Tauri builds from a Visual Studio Build Tools developer environment so MSVC library paths are available. If a regular shell fails with `cannot open file 'msvcrt.lib'`, start the environment first:

```powershell
cmd /d /s /c '"C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\Common7\Tools\VsDevCmd.bat" -arch=x64 -host_arch=x64 && set "PATH=%USERPROFILE%\.cargo\bin;%PATH%" && pnpm tauri build'
```

## Install

```powershell
pnpm install
```

If pnpm blocks `esbuild` build scripts on a fresh machine, approve the pending build once:

```powershell
pnpm approve-builds esbuild
pnpm install
```

## Run

Frontend harness for desktop UI development:

```powershell
pnpm dev
```

Desktop development after Rust/Tauri prerequisites are installed:

```powershell
pnpm tauri dev
```

`pnpm dev` is only a Vite development harness for the desktop frontend. It is useful for layout checks and frontend iteration, but it is not a supported web app. Managed installs, selected exporter persistence, exporter detection from app data, opening folders, and process execution require the desktop app.

In the harness, pickers and exports say that the desktop app is needed instead of inventing local paths.

## Managed Exporter Storage

ChatExportMate manages downloaded `imessage-exporter` binaries under the local app data directory. The current backend stores binaries in versioned folders and keeps an `active-version.txt` pointer so previous versions remain available for rollback work.

Downloaded release assets are cached under `exporter/cache/<version>/` in app data. Reinstalling or updating to a release reuses a cached asset when its file size still matches the GitHub release metadata, then stages and verifies the executable before activation.

On startup, ChatExportMate looks up the latest upstream release so it can offer an update. The lookup runs in the background, installs nothing, and is not made by the Spenlio edition.

The managed exporter flow is:

1. Check the latest upstream GitHub release.
2. Select the prebuilt asset for the current OS and architecture.
3. Prefer a direct executable asset, or download and extract the exporter binary from a `.tar.gz` asset when needed.
4. Cache the downloaded release asset locally for future reinstalls or updates.
5. Verify the staged binary can report its version.
6. Store it under the versioned managed exporter directory.
7. Activate the verified managed version.
8. Use a file you picked yourself first, then the managed binary, and finally `PATH`. Installing or switching to a managed version stops using the picked file.

Earlier managed versions stay available in the **Export tool** panel and can be switched back to after the app verifies them.

If you already have `imessage-exporter`, use **Use an imessage-exporter you already have** in the same panel. ChatExportMate verifies it with `--version`, remembers the path locally, and uses it until you install or switch to a managed version.

## Local Export Preferences

ChatExportMate restores the last export options on startup. In the desktop app, preferences are stored as a local JSON file under the Tauri app data directory. Preferences can include local paths and are not uploaded or synced by ChatExportMate.

## The Wizard

ChatExportMate asks one question per screen. An example beside the question changes with each answer, using invented messages, never yours.

1. **Messages**: pick an iPhone backup found on this computer, choose a backup folder, or on a Mac use its own Messages.
2. **Format**: web pages, plain text, or a spreadsheet. The spreadsheet choice offers all three CSV layouts described below.
3. **Dates**: everything, this month, last month, this year, or your own first and last day. Both days are included. **Last month** and the other named ranges move with the calendar.
4. **Save**: check the folder and start.

Answers are remembered, so later launches open on **Save** with everything filled in. Any answer can be changed from the row at the top.

If something goes wrong, the app says what happened, gives short numbered steps, and offers a button that does the fix, such as trying again, choosing another folder or leaving out photos. **Copy details** collects the original error for someone who can help. Check it before sending, because it can contain folder names or a name you searched for.

### Finding a backup

When there is no backup yet, the first step explains how to make one, and looks again when you come back to the window. ChatExportMate checks Apple's standard folders:

- Apple Devices or Microsoft Store iTunes on Windows: `%USERPROFILE%\Apple\MobileSync\Backup`
- Older desktop iTunes on Windows: `%AppData%\Apple Computer\MobileSync\Backup`
- Finder on macOS: `~/Library/Application Support/MobileSync/Backup`

A `Backup` folder that was moved and replaced with a junction or symlink is followed. If it was moved without a link, use **Choose another folder** and pick the device folder inside `Backup`, not `Backup` itself. It normally contains `Manifest.db`, `Manifest.plist`, `Info.plist` and `Status.plist`.

Treat backup folders as sensitive: do not upload them or share their contents when asking for support. Apple's own guide: <https://support.apple.com/en-us/108967>.

On a Mac, reading Messages directly needs Full Disk Access in **System Settings > Privacy & Security > Full Disk Access**, then a restart of the app. The app hasn't been tested on a Mac yet.

### Encrypted backups

The app can tell when a backup is encrypted and asks for its password on **Save**. The password is used for that export only. It is not saved, logged, added to support bundles or passed as a command-line argument. Finance CSV unlocks the backup inside the app and keeps the decrypted Messages database in memory; it is never written to a temporary file.

The other formats are made by `imessage-exporter`. The app types the password into its prompt in a hidden terminal. While it runs, `imessage-exporter` keeps a decrypted copy of the messages in a temporary folder made for that export. The app deletes the folder when the export finishes, fails or is stopped. If the app crashes or the computer loses power midway, the leftovers are removed the next time the app opens.

### Formats

HTML and text come from `imessage-exporter`. CSV belongs to ChatExportMate:

- **Spenlio CSV**: `spenlio-sms-export.csv` with `sender`, `received_at`, `message_id` and `message`. It uses Apple's `message.guid`, or the database row ID when that is blank, and leaves out phone-number conversations, email senders, non-SMS services and your own messages.
- **Spenlio CSV per sender**: one file for each named business sender in `spenlio-sms-export-by-sender/`, with the same columns.
- **Every message**: `chatexportmate-transcript-lines.csv` with `transcript_file`, `line_number` and `text`, converted from a text export. It starts with a byte order mark so Excel shows accents and emoji correctly. The Spenlio files do not have one.

The two Spenlio layouts do not need `imessage-exporter`. For the others, the app downloads and verifies it as the first step of the export if it is missing.

### Exporting to a folder that isn't empty

Messages go straight into an empty folder. If the folder already holds anything, such as an earlier export or your own documents, they get a new folder inside it, such as `Messages 2026-12-23`. A Spenlio CSV keeps its name and replaces the earlier file, but only once the new one is complete. The **Save** step says which of these will happen before you start.

## Export Runs And Logs

An export can be stopped while it runs. When it finishes, the app says how many conversations or rows were saved, or that nothing matched the dates. Failures are explained in plain words, with a button to the step that fixes them.

Each run writes a local log to `run-logs/export-run-<timestamp>.log` in the app data folder: command, output, exit code, times and output path. The **History** panel lists the logs, filters and previews them, and can create a support bundle in `support-bundles/`. Review a bundle before sharing it, because logs can include folder and file names.

**Test it with my messages** in the **Export tool** panel runs the exporter's own check-up (`imessage-exporter -d`) and writes that log to `diagnostic-logs/`.

## Verify

```powershell
pnpm test
pnpm test:ui
pnpm build
pnpm build:spenlio
```

`pnpm test` runs the unit tests. `pnpm test:ui` builds both editions and drives the whole wizard in Microsoft Edge, with a fake desktop and the same content security policy as the packaged app. `pnpm build` runs TypeScript checks and creates the Vite production bundle. A full desktop package requires Rust/Cargo through the Tauri CLI.

The Spenlio portable frontend can be built with `pnpm build:spenlio`. A full desktop Spenlio package uses:

```powershell
pnpm tauri:build:spenlio
```

## Publishing Alpha Releases

The **Desktop alpha build** GitHub Actions workflow always builds Windows x64 artifacts for pushed branches. It publishes a public GitHub prerelease only when one of these is true:

- A tag matching `v*-alpha.*` is pushed, for example `v0.1.0-alpha.1`.
- The workflow is run manually with **Publish release** enabled and a release tag such as `v0.1.0-alpha.1`.

While the app is experimental, use alpha semver tags such as:

```powershell
git tag v0.1.0-alpha.1
git push origin v0.1.0-alpha.1
```

The release job uploads release-ready Windows assets, marks the GitHub release as a prerelease, keeps it out of the "Latest" stable slot, and generates release notes from recent commits plus GitHub's generated changelog when pull request metadata exists.

Rust tests can be run with:

```powershell
cargo test --manifest-path src-tauri\Cargo.toml
```

There is also an ignored local-only smoke test for a real iPhone backup. It writes sensitive CSV output, so only run it with a backup you own and an output folder outside the repository:

```powershell
$env:CHAT_EXPORT_MATE_REAL_BACKUP_PATH = "path\to\device-backup-folder"
$env:CHAT_EXPORT_MATE_REAL_OUTPUT_PATH = "path\outside\the\repo"
cargo test --manifest-path src-tauri\Cargo.toml local_iphone_backup_structured_csv_smoke_export -- --ignored
```

## Project Principles

- Keep all message data local.
- Do not reimplement general `imessage-exporter` behavior. Keep app-owned format work narrow, local-first, and covered by focused tests.
- Use dynamic GitHub release discovery rather than hardcoded exporter versions.
- Keep command generation, diagnostics, release parsing, and error translation independently testable.
- Treat Windows as the current development platform while isolating platform-specific behavior for future macOS support.

## Attribution And License

ChatExportMate wraps and attributes [`ReagentX/imessage-exporter`](https://github.com/ReagentX/imessage-exporter), which is licensed under GPL-3.0. The Spenlio-compatible CSV path also uses ReagentX's GPL-3.0-or-later Rust libraries for Messages database access and encrypted backup handling. This project is intended to remain GPL-3.0 compatible.

The app includes an **About** dialog that summarizes
the local-first privacy model, upstream attribution, and GPL status for users.
Repository-level attribution lives in [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md),
and the full ChatExportMate license text lives in [LICENSE](LICENSE).
