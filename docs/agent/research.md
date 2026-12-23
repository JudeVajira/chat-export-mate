---
type: research
title: Repo Research
description: Reusable external references for ChatExportMate.
scope: repo-wide
status: active
tags: [tauri, motion, imessage-exporter, github-releases, csp]
last_checked: 2026-12-23
sources:
  - https://tauri.app/develop/calling-rust/
  - https://v2.tauri.app/reference/javascript/api/namespacepath/
  - https://v2.tauri.app/plugin/dialog/
  - https://github.com/motiondivision/motion
  - https://fontsource.org/fonts/gabarito
  - https://github.com/ReagentX/imessage-exporter/blob/4.2.0/imessage-exporter/src/app/options.rs
  - https://support.apple.com/guide/mac-help/change-privacy-security-settings-on-mac-mchl211c911f/mac
  - https://support.apple.com/en-us/108967
  - https://support.apple.com/en-us/108809
  - https://discussions.apple.com/docs/DOC-7392#relocate
  - https://github.com/ReagentX/imessage-exporter
  - https://raw.githubusercontent.com/ReagentX/imessage-exporter/develop/LICENSE
  - https://raw.githubusercontent.com/ReagentX/imessage-exporter/develop/imessage-exporter/README.md
  - https://github.com/ReagentX/imessage-exporter/releases
  - https://docs.rs/imessage-database/4.2.0
  - https://crates.io/crates/imessage-database/4.2.0
  - https://docs.rs/crabapple/0.4.7
  - https://crates.io/crates/crabapple/0.4.7
  - https://cli.github.com/manual/gh_release_create
  - https://docs.github.com/en/repositories/releasing-projects-on-github/automatically-generated-release-notes
related:
  - ./product-architecture.md
---

# Useful Sources

- Title: Tauri v2 - Calling Rust from the frontend
  URL: https://tauri.app/develop/calling-rust/
  Why it matters: Confirms the frontend-to-backend command invocation model used by this Tauri app.
  Last checked: 2026-06-27 12:03 +05:30

- Title: Tauri v2 path API
  URL: https://v2.tauri.app/reference/javascript/api/namespacepath/
  Why it matters: App data directory semantics inform where managed exporter binaries should live.
  Last checked: 2026-06-27 12:32 +05:30

- Title: Tauri v2 dialog plugin
  URL: https://v2.tauri.app/plugin/dialog/
  Why it matters: Confirms the desktop plugin used for native file and folder pickers in the export setup flow.
  Last checked: 2026-06-27 13:16 +05:30

- Title: Motion for React
  URL: https://github.com/motiondivision/motion
  Why it matters: Animates the wizard and its preview.
  Last checked: 2026-12-23 +05:30
  Notes: Read from the installed 15.0.3 source. `AnimatePresence mode="popLayout"` adds a `<style>` element, which the production CSP blocks.

- Title: Gabarito on Fontsource
  URL: https://fontsource.org/fonts/gabarito
  Why it matters: Headline typeface, bundled with the app so nothing is fetched at run time. SIL Open Font License 1.1.
  Last checked: 2026-12-23 +05:30

- Title: imessage-exporter 4.2.0 option validation
  URL: https://github.com/ReagentX/imessage-exporter/blob/4.2.0/imessage-exporter/src/app/options.rs
  Why it matters: `validate_path` refuses an export folder that already holds files of the same type, which is why repeat exports get their own folder.
  Last checked: 2026-12-23 +05:30

- Title: Apple macOS privacy and security settings
  URL: https://support.apple.com/guide/mac-help/change-privacy-security-settings-on-mac-mchl211c911f/mac
  Why it matters: Confirms the current macOS System Settings path for Full Disk Access guidance in setup permissions.
  Last checked: 2026-06-27 16:05 +05:30

- Title: Apple Support - Back up iPhone
  URL: https://support.apple.com/en-us/108967
  Why it matters: Confirms beginner-facing local iPhone backup guidance, including Windows Apple Devices/iTunes backup flow, Trust This Computer, encrypted backup option, Back Up Now, and locating backups through Manage Backups / Show in Explorer.
  Last checked: 2026-06-28 22:28 +05:30

- Title: Apple Support - If you can't remember the password for an encrypted backup
  URL: https://support.apple.com/en-us/108313
  Why it matters: Source for the "I don't know the password" steps. Reset All Settings removes the backup password and keeps messages, photos and apps. Older encrypted backups stay locked.
  Last checked: 2026-12-23 09:49 +05:30

- Title: iPhone User Guide - Reset iPhone settings to their defaults
  URL: https://support.apple.com/guide/iphone/iphea1c2fe48/ios
  Why it matters: Lists what Reset All Settings removes (network settings, Apple Pay cards, location and privacy settings; no data or media) and warns that Erase All Content and Settings removes everything. Both facts are in the password help.
  Last checked: 2026-12-23 10:18 +05:30

- Title: Apple Devices in the Microsoft Store
  URL: https://apps.microsoft.com/detail/9NP83LWLPZ9K
  Why it matters: The app that makes iPhone backups on Windows, linked from the backup guide.
  Last checked: 2026-12-23 09:50 +05:30

- Title: ImageMagick downloads
  URL: https://imagemagick.org/download/#windows
  Why it matters: Linked from the saved page when HEIC photos were not converted. The guide names the heading "Recommended for 64-Bit Windows". The older `script/download.php` address only redirects.
  Last checked: 2026-12-23 10:00 +05:30

- Title: Apple Support - Locate iPhone backups
  URL: https://support.apple.com/en-us/108809
  Why it matters: Confirms the current Apple-supported entry points for locating local iPhone backup folders on Windows and macOS. ChatExportMate uses these as the default scan roots before asking users to browse manually.
  Last checked: 2026-06-29 12:23 +05:30

- Title: Apple Community - Locate backups and relocate iOS device backups
  URL: https://discussions.apple.com/docs/DOC-7392#relocate
  Why it matters: Gives the repo-relevant relocation pattern: move the default MobileSync Backup folder and replace it with a filesystem link, so scanning Apple's default path can still find backups when the link is intact.
  Last checked: 2026-06-29 12:23 +05:30

- Title: ReagentX/imessage-exporter
  URL: https://github.com/ReagentX/imessage-exporter
  Why it matters: Upstream exporter project that ChatExportMate wraps and attributes.
  Last checked: 2026-06-27 14:05 +05:30

- Title: imessage-exporter license
  URL: https://raw.githubusercontent.com/ReagentX/imessage-exporter/develop/LICENSE
  Why it matters: Confirms upstream GPL-3.0 licensing for ChatExportMate attribution and compatibility notes.
  Last checked: 2026-06-27 14:05 +05:30

- Title: imessage-exporter binary documentation
  URL: https://raw.githubusercontent.com/ReagentX/imessage-exporter/develop/imessage-exporter/README.md
  Why it matters: Source for supported CLI flags, formats, platform/source arguments, diagnostics, and examples used by command generation.
  Last checked: 2026-12-23 10:00 +05:30
  Notes: Upstream takes the backup password through `--cleartext-password` or an interactive prompt. Version 4.2.0 refuses the prompt unless stdin is a terminal, so piping the password never worked; `terminal.rs` runs it in a hidden terminal instead. It also refuses an encrypted backup without a contacts database, and writes the decrypted Messages database to the temp folder while it runs. ChatExportMate must not use `--cleartext-password` in the normal app flow.

- Title: imessage-exporter releases
  URL: https://github.com/ReagentX/imessage-exporter/releases
  Why it matters: Release feed used to discover versions and downloadable exporter assets dynamically; API check found latest version `4.2.0` with direct binaries and `.tar.gz` archives on 2026-06-27, but future work should re-check live.
  Last checked: 2026-06-27 15:02 +05:30

- Title: imessage-database crate documentation
  URL: https://docs.rs/imessage-database/4.2.0
  Why it matters: ReagentX library used by ChatExportMate's Spenlio-compatible CSV path to read local Messages database rows, services, handles, dates, and message body fields while preserving Apple message identifiers.
  Last checked: 2026-06-29 20:25 +05:30
  Notes: `cargo info imessage-database` reported version `4.2.0`, GPL-3.0-or-later, and repository `https://github.com/ReagentX/imessage-exporter`.

- Title: imessage-database crate package
  URL: https://crates.io/crates/imessage-database/4.2.0
  Why it matters: Confirms the packaged crate metadata used by Cargo for the app-owned structured CSV implementation.
  Last checked: 2026-06-29 20:25 +05:30

- Title: crabapple crate documentation
  URL: https://docs.rs/crabapple/0.4.7
  Why it matters: ReagentX library used to open encrypted iOS backups and stream the decrypted Messages database into an in-memory SQLite connection for the current finance CSV export only.
  Last checked: 2026-06-29 20:25 +05:30
  Notes: `cargo info crabapple` reported version `0.4.7`, GPL-3.0-or-later, and repository `https://github.com/ReagentX/crabapple`.

- Title: crabapple crate package
  URL: https://crates.io/crates/crabapple/0.4.7
  Why it matters: Confirms the packaged crate metadata used by Cargo for encrypted iOS backup handling.
  Last checked: 2026-06-29 20:25 +05:30

- Title: GitHub CLI - `gh release create`
  URL: https://cli.github.com/manual/gh_release_create
  Why it matters: ChatExportMate's release workflow uses GitHub CLI to publish alpha prereleases, upload build assets, keep alpha releases out of the Latest slot, and request generated release notes.
  Last checked: 2026-07-04 19:30 +05:30

- Title: GitHub Docs - Automatically generated release notes
  URL: https://docs.github.com/en/repositories/releasing-projects-on-github/automatically-generated-release-notes
  Why it matters: Confirms the `.github/release.yml` customization model used to categorize generated release notes for public alpha releases.
  Last checked: 2026-07-04 19:30 +05:30
