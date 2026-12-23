---
type: topic
title: Product Architecture
description: Product boundary, Rust and TypeScript layering, export execution (output planning, cancellation, dates, logs), managed exporter storage, distribution, privacy, and test priorities.
scope: repo-wide
especially_when:
  - Adding or changing a Tauri command, a long-running task, or how exports are executed.
  - Changing date ranges, output folders, CSV layouts, or backup password handling.
  - Working on installs, updates and rollback of the imessage-exporter binary, or on release packaging.
status: active
tags: [tauri, react, rust, imessage-exporter, architecture, privacy, spawn_blocking, cancel_run, plan_output, finance-csv, bom]
last_checked: 2026-12-23
sources:
  - pasted project brief, 2026-06-27
  - src-tauri/src
  - src/domain/exporter
  - observed output of imessage-exporter 4.2.0 on Windows with an invented backup, 2026-12-23
related:
  - ../../AGENTS.md
  - ./wizard-ui.md
  - ./research.md
---

# Product Boundary

ChatExportMate is a desktop companion for `ReagentX/imessage-exporter`, not a replacement general exporter. The app owns discovery, download/update, configuration, command construction, execution, log presentation, diagnostics, user-friendly error translation, and narrow app-owned CSV layouts. The upstream exporter owns HTML/Text export behavior and remains the default parsing/exporting authority.

# Architecture

- This is a desktop-only Tauri app. Do not add web-app or mobile-app product surfaces, routes, packaging, or user-facing support language.
- Vite/browser rendering is a developer harness for the Tauri frontend only. Keep it useful for layout and domain checks, but never treat it as a supported runtime.
- Development-harness fallbacks may return mock or empty state, but should not persist user paths or app preferences in browser storage.
- The Spenlio SMS Exporter edition is a build flavor, not a fork. It should keep the normal user path to local iPhone backup source, output folder, and Spenlio-compatible finance CSV export. Keep general ChatExportMate capabilities in the shared backend, but do not surface HTML/Text, transcript-line CSV, exporter setup, or upstream diagnostics as primary Spenlio-edition workflows.
- Keep domain logic in TypeScript modules that can be tested without Tauri. `src/domain/exporter/` holds rules, `src/hooks/` holds state and calls to the desktop side, and components only render. The wizard itself is described in [wizard-ui.md](wizard-ui.md).
- `src-tauri/src/commands.rs` is the only Tauri command layer. Every command is `async` and does its work through `in_background` (`spawn_blocking`). A plain `fn` command runs on the window's own thread and freezes the app until it returns.
- Rust modules by concern: `export` (runs, output planning), `finance_csv` and `csv` (app-owned layouts), `exporter` (managed binary, releases), `process` (child processes), `terminal` (the exporter with a backup password), `runs` (cancellation), `backups`, `logs`, `preferences`, `support`.
- Release lookups and downloads happen only in Rust. The production CSP blocks the interface from reaching the network.
- Command generation, error translation, step rules and output planning stay separately testable.
- Use fake exporter responses and testable command-generation modules so Windows development can continue without a Messages database or iPhone backup.
- Treat platform-specific behavior as an adapter boundary rather than a condition spread across UI components.
- Native file and folder selection flows go through the Tauri dialog plugin via `src/services/tauriBridge.ts`; the development browser harness should report desktop-runtime-only behavior rather than inventing local paths.
- Source selection is platform-specific: macOS custom sources use a `chat.db` file picker, while iOS custom sources use a backup-folder picker. Attachment roots are macOS-only and should not be emitted for iOS commands.
- Beginner source selection finds backups by itself and preselects the newest. When there is none, show how to make one before offering a folder picker. Rescan when the window regains focus, since people switch to Apple's app to make the backup.
- Source defaults should follow the detected host OS. On Windows, default and empty saved source settings should align to iPhone backup and hide Mac `chat.db` choices from the primary flow; on macOS, the Mac Messages path can be offered.
- iPhone backup discovery should stay conservative: scan Apple's documented MobileSync backup roots for the current OS, require normal iOS backup marker files in child folders, and follow filesystem links at the default `Backup` folder so junction/symlink relocations still work. Do not scan arbitrary drives or parse message contents during discovery. `Manifest.plist` is readable without a password and supplies the phone's name and whether the backup is encrypted, so the interface only asks when it is missing.
- Encrypted iPhone backup support must use a volatile in-app password prompt. Never use upstream `--cleartext-password` in the normal app flow, and never persist, log, display, preview, or include backup passwords in preferences, support bundles, process args, command previews, or telemetry. For app-owned finance CSV, unlock the backup in the Tauri backend and stream the decrypted Messages database into an in-memory SQLite connection; do not write a decrypted temp database file.
- `imessage-exporter` reads a password only from a real terminal and refuses a pipe, so `terminal.rs` runs it in a hidden one (ConPTY on Windows) and types the password there. While it works, the exporter itself writes a decrypted database to the temp folder. Give it a private temp folder and delete that folder when the run ends, also after a stop. The folder holds a locked file while it is in use, so the next launch or export can tell a crashed run's leftovers from a running one and delete them at once.
- The password is only ever typed. The terminal can echo that one line, so drop it. Don't blank the password everywhere: that hides it in "the password was incorrect", and a gap in a known path reveals it.
- iPhones store `sms.db` in write-ahead mode, which SQLite cannot open from memory. `RollbackJournalReader` switches the two header bytes while the database is being decrypted.
- Keep Tauri `security.csp` enabled for packaged builds. If local development needs extra Vite/HMR allowances, use `devCsp` rather than setting the production CSP back to `null`.
- Existing exporter binary selection also goes through `src/services/tauriBridge.ts`; the backend must verify the selected binary with `--version` before saving it.
- Keep framework/runtime names such as Tauri out of normal user-facing app copy. Use plain phrases such as "desktop app"; keep implementation terminology in developer docs, diagnostics internals, or code.

# Managed Exporter

- Managed downloads live under Tauri app data in an `exporter/versions/<version>/` layout.
- Downloaded release assets are cached under Tauri app data `exporter/cache/<version>/` and should be reused only when the cached file still matches known release metadata such as asset size.
- `active-version.txt` points to the currently selected managed binary; keep older version folders for future rollback support.
- Managed installs and rollback activation should probe the candidate binary successfully before writing `active-version.txt`.
- Managed install, update and rollback attempts report their outcome in plain English, with recovery guidance on failure.
- Exporter detection prefers a file the user picked, then the active managed binary, then `PATH`. Installing or switching to a managed version forgets the picked file, so the latest choice wins.
- Startup looks up the latest release so the UI can show an update. It is metadata-only, must not hold up the interface, and must not install or run anything. The Spenlio edition never makes this request.
- Prefer direct executable release assets over `.tar.gz` archives, but managed installs should extract the expected exporter binary from `.tar.gz` assets when a direct binary is not available.
- The Tauri desktop runtime owns filesystem writes, managed installs, and durable user settings. Development-harness fallback state must not become a supported web-app behavior.

# Distribution

- ChatExportMate is currently an experimental alpha. Keep package metadata, README language, and CI artifact names aligned with that alpha posture until the user decides it is stable enough for normal releases.
- GitHub Actions publishes Windows x64 alpha artifacts from `.github/workflows/desktop-alpha-build.yml` in two forms: an unsigned NSIS setup installer and a portable app folder containing the release executable plus license/readme files.
- The same workflow publishes ChatExportMate and Spenlio SMS Exporter Windows installer artifacts, portable artifacts, and release-ready `.exe`/`.zip` assets. Spenlio artifacts must be named separately from ChatExportMate and use the Spenlio edition app identifier so local app data is kept separate.
- Public GitHub releases are alpha prereleases only. The release job runs on pushed `v*-alpha.*` tags or an explicit manual publish input using an alpha semver tag, uploads the release-ready Windows assets, keeps alpha releases out of the stable "Latest" slot, and prepends commit-subject notes before GitHub's generated release notes.
- Portable artifacts should avoid system install integration, shortcuts, and uninstallers, but they still use the normal app data location for their edition's identifier. General ChatExportMate app data may include managed exporter binaries; the Spenlio edition should not require managed exporter setup for its normal finance CSV flow.
- If the portable executable appears to be running from a temporary compressed-folder location, the app should warn the user to extract the ZIP before continuing. This warning is about launch stability and is separate from export output-folder writability.
- Keep the MSI target disabled while using human-readable alpha prerelease versions such as `0.1.0-alpha.0`; Tauri's MSI bundler rejects non-numeric prerelease identifiers.

# Export Execution And Logs

- Export options are restored from local app data on startup and saved after changes. The Tauri runtime owns the JSON file. Password-like fields are stripped again on the Rust side.
- Exports run through `std::process::Command`, or `terminal.rs` when there is a password, with explicit arguments. There is no shell, so expand `~` (`resolve_path`) before passing a path to the exporter.
- `plan_output` decides where a run goes. The exporter refuses a folder that already holds files of its type, numbers photos in a way that repeats between phones, and can write thousands of files. So messages go straight only into an empty folder; anywhere else they get a new `Messages YYYY-MM-DD` folder inside it. Finance files keep their name and replace the previous file. The interface says either one first. The new finance file is written beside the old one and swapped in only when complete (`replace_when_finished`).
- Checks of the chosen folder can overlap (window focus, format change, start of a run), so each one needs its own test file name.
- Output is streamed as typed events filtered by a per-run event id, batched before rendering, and capped in the interface. The complete output goes to the saved log.
- `cancel_run` stops a run by event id: it ends the child process and the photo and video converters it started, or stops the finance reader between messages. Closing the window during a run asks first.
- Look for the exporter at the start of every run, not only at launch. An antivirus program can remove it in between.
- `imessage-exporter` mentions every photo it could not copy or convert, then carries on. The line that ended the run starts with `Unable to export:`, `Invalid configuration:` or `Invalid command line options:`. Error rules read from the last of those.
- Failing to write a log must not make a finished export look failed.
- Every attempt writes a log under app data `run-logs/` with command, stdout, stderr, exit code, timestamps and output path. A stopped run is marked `cancelled`, not failed.
- `imessage-exporter` writes progress and harmless warnings to stderr on every Windows run. Drop them with `withoutNotices` before matching a failure, or "will not be converted" explains everything.
- Exit code 0 does not mean something was exported. It always writes an `orphaned` file, so count the other files (`ExporterFiles`).
- Date ranges have names. Named ranges are worked out again at launch, on window focus and at the start of a run, so "Last month" follows the calendar; only `custom` keeps exact days. Both ends are included. The exporter's `-e` stops at the *start* of that day, so pass the day after.
- Saved log previews are constrained to known log folders and `.log` names, and capped for large files.
- Open folders and logs with the `open_local_path` command. The opener plugin's default permissions do not include opening paths, and the command only accepts folders and this app's own logs.
- Support bundles are created locally under `support-bundles/`, copy saved logs, include a short manifest, and remind people to review them before sharing.
- When the exporter is missing and a release fits this computer, install it as the first step of the run. Do not send people to another screen for it.
- CSV is an app-owned format. Do not send `-f csv` to upstream unless upstream explicitly supports it.
  - Spenlio finance layouts read local Messages database fields through upstream ReagentX libraries, preserve Apple `message.guid` where present, fall back to the SQLite message row ID, and skip phone-number conversations, email senders, non-SMS services and the user's own messages. They never need the external exporter. For encrypted iPhone backups the decrypted database stays in memory.
  - Keep the `sender`, `received_at`, `message_id`, `message` contract, UTF-8 without a byte order mark.
  - The transcript-line layout converts the exporter's text files, reading only the top level of the export folder. It keeps `transcript_file`, `line_number`, `text`, and starts with a byte order mark so Excel reads accents and emoji.

# Diagnostics

- Check that the output folder is writable by creating and removing a small file, whenever the folder or format changes and again just before a run.
- `imessage-exporter -d` runs only when someone asks for it from the Export tool panel, and writes a log under `diagnostic-logs/`.

# Privacy

- Do not upload messages, exports, logs containing message content, or user-selected paths by default.
- Do not require accounts or cloud services.
- Do not add analytics by default.
- Logs should be useful for bug reports but should keep raw details inspectable and exportable under user control.
- Saved export preferences are local state and may include user-selected paths; do not sync or upload them by default.

# Licensing And Attribution

- Keep user-facing privacy and license text visible in the app, currently through the About panel.
- Keep `ACKNOWLEDGEMENTS.md`, `README.md`, and the About panel aligned when attribution, license, warranty, or upstream wrapper language changes.
- ChatExportMate is GPL-3.0-or-later and wraps `ReagentX/imessage-exporter`, which is GPL-3.0 licensed. Do not describe ChatExportMate as the parser or as an official upstream app.

# Testing Focus

Prioritize tests for:

- command generation, output planning and date boundaries
- step blockers, landing step and stage scenes
- release asset selection and version comparison
- error translation from real stderr, word for word
- complete flows in both editions through `pnpm test:ui`
- optional real-backup smoke coverage through the ignored `local_iphone_backup_structured_csv_smoke_export` Rust test; run it only with explicit `CHAT_EXPORT_MATE_REAL_BACKUP_PATH` and `CHAT_EXPORT_MATE_REAL_OUTPUT_PATH`, and keep output outside the repo

To test encrypted backups, use `sample_backup.rs`. It builds one from invented data, and its ignored test `write_sample_backup` saves one for trying the whole app (password `opensesame`). The ignored test `the_real_exporter_accepts_the_password` runs the real exporter against it.

To try the packaged app on Windows without touching real messages or settings:

- Build with a different `identifier`, and start it with `USERPROFILE`, `HOME` and `APPDATA` pointing to an invented home folder. That folder needs existing `AppData/Roaming` and `AppData/Local`, or the app data lookup fails with "unknown path".
- Drive it through Windows UI Automation. WebView2 159 did not open a `--remote-debugging-port`, in builds with or without developer tools.

# UX Notes

- The app is a short wizard with one question per screen. History, the export tool and About are panels, never steps.
- Show the chosen backup folder and export folder in full, with actions to change them and open them in the file manager.
- Do not expose dry-run or preview mode as a normal-user workflow.
- Every problem must be solvable by a 12-year-old without help: say what happened, give short numbered steps, and make the main button do the fix. See [wizard-ui.md](wizard-ui.md). Keep the exact command and error text under a disclosure.
- Prefer words people use: "backup", "dates", "folder". Keep `chat.db`, HEIC and similar terms for the places where someone has to act on them.
