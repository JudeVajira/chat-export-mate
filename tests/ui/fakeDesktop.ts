import type {
  ExporterRelease,
  IphoneBackupCandidate,
  StoredLogEntry,
} from "../../src/domain/exporter/types";

/**
 * Describes the desktop the UI should believe it is running on. All paths and messages are
 * invented; nothing here reads a real backup.
 */
export interface FakeDesktopScenario {
  backups?: IphoneBackupCandidate[];
  /** Backups that exist but are not in Apple's usual folders. */
  otherBackups?: IphoneBackupCandidate[];
  /** What the folder picker returns. `null` means it was closed. */
  pickedPath?: string | null;
  os?: "windows" | "macos";
  /** Saved options, merged over the app defaults. `null` means a first launch. */
  savedOptions?: Record<string, unknown> | null;
  exporterInstalled?: boolean;
  outputWritable?: boolean;
  /** The chosen folder already holds an earlier export. */
  folderHasExport?: boolean;
  exportOutcome?: "success" | "failure" | "never-finishes";
  exportStderr?: string;
  conversationCount?: number;
  heicCount?: number;
  outputLines?: string[];
  logs?: StoredLogEntry[];
  /** `null` simulates being offline; "never-resolves" simulates a hanging network. */
  release?: ExporterRelease | null | "never-resolves";
  onboarded?: boolean;
  /** The app was started without extracting its ZIP file. */
  insideZip?: boolean;
  /** GitHub can't be reached when the export tool is needed. */
  installFails?: boolean;
  /** Commands that answer with an error, or never answer. */
  fails?: string[];
  hangs?: string[];
}

export interface FakeDesktopCall {
  command: string;
  args: unknown;
}

export const sampleBackup: IphoneBackupCandidate = {
  id: "C:\\Users\\Sam\\Apple\\MobileSync\\Backup\\00008110-0011223344556677",
  path: "C:\\Users\\Sam\\Apple\\MobileSync\\Backup\\00008110-0011223344556677",
  resolvedPath: "\\\\?\\C:\\Users\\Sam\\Apple\\MobileSync\\Backup\\00008110-0011223344556677",
  rootPath: "C:\\Users\\Sam\\Apple\\MobileSync\\Backup",
  source: "Apple Devices or Microsoft Store iTunes",
  displayName: "Backup ending 44556677",
  deviceName: "Sam's iPhone",
  encrypted: false,
  lastModified: Date.UTC(2026, 6, 9, 14, 12),
  relocated: false,
};

export const olderBackup: IphoneBackupCandidate = {
  ...sampleBackup,
  id: "D:\\Archive\\Backup\\00008030-99aabbccddeeff00",
  path: "C:\\Users\\Sam\\Apple\\MobileSync\\Backup\\00008030-99aabbccddeeff00",
  resolvedPath: "D:\\Archive\\Backup\\00008030-99aabbccddeeff00",
  displayName: "Backup ending ddeeff00",
  deviceName: "Sam's old iPhone",
  encrypted: true,
  lastModified: Date.UTC(2025, 10, 2, 9, 30),
  relocated: true,
};

export const sampleRelease: ExporterRelease = {
  version: "4.2.0",
  releaseUrl: "https://github.com/ReagentX/imessage-exporter/releases/tag/4.2.0",
  publishedAt: "2026-05-01T00:00:00Z",
};

export const sampleLogs: StoredLogEntry[] = [
  {
    id: "export:export-run-1783600000000.log",
    kind: "export",
    fileName: "export-run-1783600000000.log",
    path: "C:\\Users\\Sam\\AppData\\Roaming\\com.chatexportmate.desktop\\run-logs\\export-run-1783600000000.log",
    command: "imessage-exporter -f html -o C:\\Users\\Sam\\Documents\\Messages",
    success: true,
    exitCode: 0,
    startedAt: "1783600000000",
    completedAt: "1783600090000",
    outputPath: "C:\\Users\\Sam\\Documents\\Messages",
  },
  {
    id: "export:export-run-1783500000000.log",
    kind: "export",
    fileName: "export-run-1783500000000.log",
    path: "C:\\Users\\Sam\\AppData\\Roaming\\com.chatexportmate.desktop\\run-logs\\export-run-1783500000000.log",
    command: "ChatExportMate structured export: Spenlio finance CSV",
    success: false,
    cancelled: false,
    exitCode: null,
    startedAt: "1783500000000",
    completedAt: "1783500004000",
    outputPath: "C:\\Users\\Sam\\Documents\\Messages",
  },
  {
    id: "diagnostic:diagnostic-run-1783400000000.log",
    kind: "diagnostic",
    fileName: "diagnostic-run-1783400000000.log",
    path: "C:\\Users\\Sam\\AppData\\Roaming\\com.chatexportmate.desktop\\diagnostic-logs\\diagnostic-run-1783400000000.log",
    command: "imessage-exporter -d -a iOS",
    success: true,
    exitCode: 0,
    startedAt: "1783400000000",
    completedAt: "1783400002000",
    outputPath: null,
  },
];

/**
 * Runs in the page before the app boots and stands in for the Tauri runtime. Must stay
 * self-contained: Playwright serializes it, so it cannot reference anything outside itself.
 */
export function installFakeDesktop(input: {
  scenario: FakeDesktopScenario;
  defaultRelease: ExporterRelease;
}): void {
  const { scenario, defaultRelease } = input;
  const page = window as unknown as Record<string, unknown>;
  const callbacks = new Map<number, (payload: unknown) => void>();
  const listeners = new Map<string, number[]>();
  const calls: FakeDesktopCall[] = [];
  let nextId = 1;
  let exporterInstalled = scenario.exporterInstalled ?? true;
  let version = "4.2.0";
  let customPath: string | null = null;

  if (scenario.onboarded !== false) {
    window.localStorage.setItem("chatexportmate.onboarded.general", "true");
    window.localStorage.setItem("chatexportmate.onboarded.spenlio", "true");
  }

  const never = new Promise<never>(() => undefined);
  const wait = (milliseconds: number) =>
    new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));

  const emit = (event: string, payload: unknown) => {
    for (const id of listeners.get(event) ?? []) {
      callbacks.get(id)?.({ event, id, payload });
    }
  };

  const probe = () => {
    const found = customPath !== null || exporterInstalled;
    return {
      found,
      path:
        customPath ??
        (exporterInstalled
          ? `C:\\Users\\Sam\\AppData\\Roaming\\exporter\\${version}\\imessage-exporter.exe`
          : null),
      version: found ? version : null,
      raw_version_output: found ? `imessage-exporter ${version}` : null,
      error: found ? null : "imessage-exporter was not found on PATH",
      managed: found && customPath === null,
      source: customPath ? "custom" : exporterInstalled ? "managed" : "missing",
    };
  };

  const managedState = () => ({
    installRoot: "C:\\Users\\Sam\\AppData\\Roaming\\com.chatexportmate.desktop\\exporter",
    activePath: exporterInstalled ? probe().path : null,
    activeVersion: exporterInstalled ? version : null,
    installedVersions: exporterInstalled ? ["4.2.0", "4.1.0"] : [],
    error: null,
  });

  const known = () => [...(scenario.backups ?? []), ...(scenario.otherBackups ?? [])];
  const withoutPrefix = (path?: string | null) => path?.replace("\\\\?\\", "");
  let cancel: (() => void) | undefined;

  const release = scenario.release === undefined ? defaultRelease : scenario.release;

  const handlers: Record<string, (args: Record<string, never>) => unknown> = {
    get_system_snapshot: () => ({
      os: scenario.os ?? "windows",
      arch: "x86_64",
      family: scenario.os === "macos" ? "unix" : "windows",
      default_exporter_name: "imessage-exporter.exe",
      executable_path: null,
      inside_zip: scenario.insideZip ?? false,
    }),
    get_export_preferences: () =>
      scenario.savedOptions
        ? {
            schemaVersion: 1,
            savedAt: "2026-07-10T00:00:00.000Z",
            options: {
              format: "html",
              platform: "iOS",
              outputPath: "C:\\Users\\Sam\\Documents\\Messages",
              databasePath: "",
              encryptedBackup: false,
              attachmentRoot: "",
              copyMethod: "full",
              startDate: "",
              endDate: "",
              conversationFilter: "",
              customName: "",
              csvLayout: "transcriptLines",
              useCallerId: false,
              noLazyImages: false,
              ignoreDiskWarning: false,
              noProgress: true,
              ...scenario.savedOptions,
            },
          }
        : null,
    save_export_preferences: () => null,
    detect_exporter: probe,
    get_exporter_management_state: managedState,
    list_iphone_backups: () => scenario.backups ?? [],
    describe_iphone_backup: (args) => {
      const { path } = args.request as { path: string };
      return (
        known().find((backup) =>
          [backup.path, withoutPrefix(backup.resolvedPath)].includes(path),
        ) ?? null
      );
    },
    cancel_run: () => {
      cancel?.();
      return Boolean(cancel);
    },
    list_exporter_logs: () => scenario.logs ?? [],
    get_stored_log_detail: (args) => {
      const request = args.request as { fileName: string };
      const entry = (scenario.logs ?? []).find((log) => log.fileName === request.fileName);
      return {
        entry,
        content: `started_at: ${entry?.startedAt}\nsuccess: ${entry?.success}\ncommand: ${entry?.command}\n\nstdout:\nDone.\n`,
        size: 182,
        truncated: false,
      };
    },
    create_support_bundle: () => ({
      bundlePath: "C:\\Users\\Sam\\support-bundle",
      manifestPath: "C:\\Users\\Sam\\support-bundle\\manifest.txt",
      logCount: (scenario.logs ?? []).length,
      createdAt: "1783600000000",
    }),
    check_output_access: (args) => {
      const { csvLayout, outputPath, requestedFormat } = args.request as Record<string, string>;
      const writable = scenario.outputWritable ?? true;
      const resolvedPath = outputPath
        .replace(/^~/u, "C:\\Users\\Sam")
        .replace(/\//gu, "\\");
      const finance = requestedFormat === "csv" && csvLayout !== "transcriptLines";
      const repeat = scenario.folderHasExport ?? false;
      return {
        path: outputPath,
        resolvedPath,
        exportPath: repeat && !finance ? `${resolvedPath}\\Messages 2026-12-23` : resolvedPath,
        replaces: repeat && finance ? "spenlio-sms-export.csv" : null,
        writable,
        checkedAt: "1783600000000",
        detail: writable ? "Output folder is writable." : "Output folder is not writable.",
        error: writable ? null : "Access is denied. (os error 5)",
      };
    },
    check_latest_exporter_release: () => {
      if (release === "never-resolves") {
        return never;
      }
      if (release === null) {
        throw "error sending request for url";
      }
      return release;
    },
    install_latest_exporter: async () => {
      await wait(400);
      if (scenario.installFails) {
        throw "error sending request for url (https://github.com/ReagentX/imessage-exporter)";
      }
      exporterInstalled = true;
      return {
        release,
        assetName: "imessage-exporter-x86_64-pc-windows-gnu.exe",
        binaryPath: probe().path,
        cachePath: "C:\\Users\\Sam\\cache\\imessage-exporter.exe",
        cacheStatus: "downloaded",
        probe: probe(),
        state: managedState(),
      };
    },
    execute_exporter: async (args) => {
      const request = args.request as {
        eventId: string;
        outputPath: string;
        displayCommand: string;
        requestedFormat: string;
        csvLayout?: string;
      };
      for (const line of scenario.outputLines ?? ["Reading the selected Messages source."]) {
        emit("chatexportmate://process-output", {
          eventId: request.eventId,
          kind: "export",
          stream: "stdout",
          line,
          timestamp: String(Date.now()),
        });
      }
      // An export that never finishes by itself still answers when it is stopped.
      const cancelled =
        scenario.exportOutcome === "never-finishes" &&
        (await new Promise<boolean>((resolve) => {
          cancel = () => resolve(true);
        }));
      await wait(200);
      const success = !cancelled && scenario.exportOutcome !== "failure";
      const structured = request.requestedFormat === "csv" && request.csvLayout !== "transcriptLines";
      return {
        command: request.displayCommand,
        stdout: success
          ? structured
            ? "ChatExportMate created structured CSV output: spenlio-sms-export.csv (1284 rows, 1 file)\n"
            : "Done.\n"
          : "",
        stderr: success ? "" : (scenario.exportStderr ?? "The backup password did not work."),
        exitCode: success ? 0 : 1,
        success,
        cancelled,
        startedAt: "1783600000000",
        completedAt: "1783600092000",
        logPath: "C:\\Users\\Sam\\run-logs\\export-run-1783600000000.log",
        outputPath: request.outputPath,
        csvPath:
          structured && success
            ? `${request.outputPath}\\${request.csvLayout === "spenlioBySender" ? "spenlio-sms-export-by-sender" : "spenlio-sms-export.csv"}`
            : null,
        rowCount: request.requestedFormat === "csv" && success ? 1284 : null,
        fileCount: request.requestedFormat === "csv" && success ? 1 : null,
        senderCount: structured && success ? 14 : null,
        conversationCount: success && !structured ? (scenario.conversationCount ?? 38) : null,
        heicCount: success && !structured ? (scenario.heicCount ?? 0) : null,
      };
    },
    activate_managed_exporter_version: (args) => {
      version = (args.request as { version: string }).version;
      customPath = null;
      return { probe: probe(), state: managedState() };
    },
    set_custom_exporter_path: (args) => {
      customPath = (args.request as { path: string }).path;
      return probe();
    },
    clear_custom_exporter_path: () => {
      customPath = null;
      return probe();
    },
    run_exporter_diagnostics: () => ({
      command: "imessage-exporter -d",
      stdout: "iMessage Database Diagnostics",
      stderr: "",
      exitCode: 0,
      success: true,
      startedAt: "1783600000000",
      completedAt: "1783600001000",
      logPath: "C:\\Users\\Sam\\diagnostic-logs\\diagnostic-run-1.log",
    }),
    "plugin:event|listen": (args) => {
      const { event, handler } = args as unknown as { event: string; handler: number };
      listeners.set(event, [...(listeners.get(event) ?? []), handler]);
      return handler;
    },
    "plugin:event|unlisten": () => undefined,
    "plugin:dialog|open": () =>
      scenario.pickedPath === undefined
        ? "C:\\Users\\Sam\\Desktop\\Picked folder"
        : scenario.pickedPath,
    open_local_path: () => null,
  };

  page.__fakeDesktopCalls = calls;
  page.__fakeDesktopScenario = scenario;
  page.__fakeDesktopEmit = emit;
  page.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
  page.__TAURI_INTERNALS__ = {
    transformCallback(callback: (payload: unknown) => void) {
      const id = nextId++;
      callbacks.set(id, callback);
      return id;
    },
    unregisterCallback: (id: number) => callbacks.delete(id),
    async invoke(command: string, args: Record<string, never> = {}) {
      calls.push({ command, args });
      const handler = handlers[command];
      if (!handler) {
        throw `Unknown command in fake desktop: ${command}`;
      }
      await wait(5);
      if (scenario.hangs?.includes(command)) {
        await never;
      }
      if (scenario.fails?.includes(command)) {
        throw "Access is denied. (os error 5)";
      }
      return handler(args);
    },
  };
}
