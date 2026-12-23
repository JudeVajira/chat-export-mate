import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import {
  normalizeLocalPathForDisplay,
  normalizeLocalPathTextForDisplay,
} from "../domain/exporter/paths";
import { coerceExportPreferences, createExportPreferences } from "../domain/exporter/preferences";
import type {
  DiagnosticRunRequest,
  DiagnosticRunResult,
  ExportOptions,
  ExportPreferences,
  ExportRunRequest,
  ExportRunResult,
  ExporterProbe,
  ExporterRelease,
  IphoneBackupCandidate,
  ManagedActivationResult,
  ManagedExporterState,
  ManagedInstallResult,
  OutputAccessCheck,
  ProcessOutputEvent,
  StoredLogDetail,
  StoredLogEntry,
  SupportBundleResult,
  SystemSnapshot,
} from "../domain/exporter/types";

const PROCESS_OUTPUT_EVENT = "chatexportmate://process-output";

/** False in `pnpm dev` without the desktop shell, where only the interface works. */
export const isDesktop = "__TAURI_INTERNALS__" in window;

export async function getSystemSnapshot(): Promise<SystemSnapshot> {
  if (isDesktop) {
    return call("get_system_snapshot");
  }

  const windows = navigator.userAgent.includes("Windows");
  return {
    os: windows ? "windows" : "unknown",
    arch: "x64",
    family: "browser",
    default_exporter_name: windows ? "imessage-exporter.exe" : "imessage-exporter",
  };
}

export async function loadExportPreferences(): Promise<ExportPreferences | null> {
  return isDesktop ? coerceExportPreferences(await call("get_export_preferences")) : null;
}

export async function saveExportPreferences(options: ExportOptions): Promise<void> {
  if (isDesktop) {
    await call("save_export_preferences", { preferences: createExportPreferences(options) });
  }
}

export function detectExporter(): Promise<ExporterProbe> {
  return call("detect_exporter");
}

export function setCustomExporterPath(path: string): Promise<ExporterProbe> {
  return call("set_custom_exporter_path", { path });
}

export function clearCustomExporterPath(): Promise<ExporterProbe> {
  return call("clear_custom_exporter_path");
}

export function getExporterManagementState(): Promise<ManagedExporterState> {
  return call("get_exporter_management_state");
}

export function checkLatestExporterRelease(): Promise<ExporterRelease> {
  return call("check_latest_exporter_release");
}

export function installLatestExporter(): Promise<ManagedInstallResult> {
  return call("install_latest_exporter");
}

export function activateManagedExporterVersion(version: string): Promise<ManagedActivationResult> {
  return call("activate_managed_exporter_version", { version });
}

export async function executeExporter(request: ExportRunRequest): Promise<ExportRunResult> {
  const result = await call<ExportRunResult>("execute_exporter", {
    ...request,
    outputPath: normalizeLocalPathForDisplay(request.outputPath),
    sourcePath: request.sourcePath && normalizeLocalPathForDisplay(request.sourcePath),
  });

  return {
    ...result,
    stdout: normalizeLocalPathTextForDisplay(result.stdout),
    stderr: normalizeLocalPathTextForDisplay(result.stderr),
    logPath: normalizeLocalPathForDisplay(result.logPath),
    outputPath: normalizeLocalPathForDisplay(result.outputPath),
    csvPath: result.csvPath && normalizeLocalPathForDisplay(result.csvPath),
  };
}

/** Asks a running export to stop. Returns false when it had already finished. */
export function cancelRun(eventId: string): Promise<boolean> {
  return call("cancel_run", { eventId });
}

export async function runExporterDiagnostics(
  request: DiagnosticRunRequest,
): Promise<DiagnosticRunResult> {
  const result = await call<DiagnosticRunResult>("run_exporter_diagnostics", request);

  return {
    ...result,
    stdout: normalizeLocalPathTextForDisplay(result.stdout),
    stderr: normalizeLocalPathTextForDisplay(result.stderr),
    logPath: normalizeLocalPathForDisplay(result.logPath),
  };
}

export async function subscribeToProcessOutput(
  onOutput: (event: ProcessOutputEvent) => void,
): Promise<() => void> {
  if (!isDesktop) {
    return () => undefined;
  }

  return listen<ProcessOutputEvent>(PROCESS_OUTPUT_EVENT, ({ payload }) => {
    onOutput({ ...payload, line: normalizeLocalPathTextForDisplay(payload.line) });
  });
}

export async function checkOutputAccess({
  csvLayout,
  format,
  outputPath,
}: Pick<ExportOptions, "csvLayout" | "format" | "outputPath">): Promise<OutputAccessCheck> {
  const check = await call<OutputAccessCheck>("check_output_access", {
    outputPath: normalizeLocalPathForDisplay(outputPath),
    requestedFormat: format,
    csvLayout,
  });

  return {
    ...check,
    path: normalizeLocalPathForDisplay(check.path),
    resolvedPath: normalizeLocalPathForDisplay(check.resolvedPath),
    exportPath: normalizeLocalPathForDisplay(check.exportPath),
  };
}

export async function listIphoneBackups(): Promise<IphoneBackupCandidate[]> {
  return isDesktop
    ? (await call<IphoneBackupCandidate[]>("list_iphone_backups")).map(normalizeBackup)
    : [];
}

/** Returns `null` when the folder is not an iPhone backup. */
export async function describeIphoneBackup(path: string): Promise<IphoneBackupCandidate | null> {
  const backup = await call<IphoneBackupCandidate | null>("describe_iphone_backup", { path });
  return backup && normalizeBackup(backup);
}

export async function listExporterLogs(): Promise<StoredLogEntry[]> {
  return isDesktop ? (await call<StoredLogEntry[]>("list_exporter_logs")).map(normalizeLog) : [];
}

export async function getStoredLogDetail(log: StoredLogEntry): Promise<StoredLogDetail> {
  const detail = await call<StoredLogDetail>("get_stored_log_detail", {
    kind: log.kind,
    fileName: log.fileName,
  });

  return {
    ...detail,
    entry: normalizeLog(detail.entry),
    content: normalizeLocalPathTextForDisplay(detail.content),
  };
}

export function createSupportBundle(): Promise<SupportBundleResult> {
  return call("create_support_bundle");
}

/** Shows a folder in the file manager, or opens one of the app's own logs. */
export async function openLocalPath(path: string): Promise<void> {
  await call("open_local_path", { path });
}

export function selectOutputFolder(): Promise<string | null> {
  return selectPath({ directory: true, title: "Choose where to save" });
}

export function selectBackupFolder(): Promise<string | null> {
  return selectPath({ directory: true, title: "Choose an iPhone backup folder" });
}

export function selectDatabaseFile(): Promise<string | null> {
  return selectPath({
    directory: false,
    filters: [{ name: "Messages database", extensions: ["db"] }],
    title: "Choose a Messages database",
  });
}

export function selectAttachmentFolder(): Promise<string | null> {
  return selectPath({ directory: true, title: "Choose the attachments folder" });
}

export function selectExporterBinary(): Promise<string | null> {
  return selectPath({ directory: false, title: "Choose an export tool" });
}

async function call<T>(command: string, request?: object): Promise<T> {
  requireDesktop();
  return asError(invoke<T>(command, request && { request }));
}

async function selectPath(options: Parameters<typeof open>[0]): Promise<string | null> {
  requireDesktop();
  const selected = await asError(open({ ...options, multiple: false }));
  return typeof selected === "string" ? normalizeLocalPathForDisplay(selected) : null;
}

function requireDesktop(): void {
  if (!isDesktop) {
    throw new Error("This only works in the desktop app.");
  }
}

/** Commands reject with plain strings; the rest of the app expects errors. */
async function asError<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

function normalizeLog(log: StoredLogEntry): StoredLogEntry {
  return {
    ...log,
    path: normalizeLocalPathForDisplay(log.path),
    command: log.command && normalizeLocalPathTextForDisplay(log.command),
    outputPath: log.outputPath && normalizeLocalPathForDisplay(log.outputPath),
  };
}

function normalizeBackup(backup: IphoneBackupCandidate): IphoneBackupCandidate {
  return {
    ...backup,
    path: normalizeLocalPathForDisplay(backup.path),
    resolvedPath: backup.resolvedPath && normalizeLocalPathForDisplay(backup.resolvedPath),
    rootPath: normalizeLocalPathForDisplay(backup.rootPath),
  };
}
