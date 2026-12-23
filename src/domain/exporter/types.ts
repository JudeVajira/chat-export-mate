export type ExportFormat = "html" | "txt" | "csv";

export type ExportPlatform = "macOS" | "iOS";

export type AttachmentCopyMethod = "disabled" | "clone" | "basic" | "full";

export type CsvExportLayout = "spenlioCombined" | "spenlioBySender" | "transcriptLines";

/** `custom` keeps the exact dates; every other range is worked out again each time it is used. */
export type DateRange = "all" | "thisMonth" | "lastMonth" | "thisYear" | "custom";

export interface ExportOptions {
  format: ExportFormat;
  platform: ExportPlatform;
  outputPath: string;
  databasePath?: string;
  encryptedBackup: boolean;
  attachmentRoot?: string;
  copyMethod: AttachmentCopyMethod;
  dateRange: DateRange;
  /** First day to include, as YYYY-MM-DD. */
  startDate?: string;
  /** Last day to include, as YYYY-MM-DD. */
  endDate?: string;
  conversationFilter?: string;
  customName?: string;
  csvLayout: CsvExportLayout;
  useCallerId: boolean;
  noLazyImages: boolean;
  ignoreDiskWarning: boolean;
  noProgress: boolean;
}

export interface ExportPreferences {
  schemaVersion: 1;
  options: ExportOptions;
  savedAt: string;
}

export interface BuiltCommand {
  executablePath: string;
  args: string[];
  displayCommand: string;
  requestedFormat: ExportFormat;
  exporterFormat: "html" | "txt";
  csvLayout?: CsvExportLayout;
}

export interface ExportRuntimeSecrets {
  backupPassword?: string;
}

export interface ExportRunRequest extends BuiltCommand {
  eventId?: string;
  outputPath: string;
  platform?: ExportPlatform;
  sourcePath?: string;
  startDate?: string;
  endDate?: string;
  conversationFilter?: string;
  backupPassword?: string;
}

export interface ExportRunResult {
  command: string;
  stdout: string;
  stderr: string;
  exitCode?: number | null;
  success: boolean;
  cancelled: boolean;
  startedAt: string;
  completedAt: string;
  /** Empty when the log could not be written. */
  logPath: string;
  outputPath: string;
  csvPath?: string | null;
  rowCount?: number | null;
  fileCount?: number | null;
  senderCount?: number | null;
  /** Conversations the export tool wrote. It also reports success when nothing matched. */
  conversationCount?: number | null;
  /** Photos left in Apple's HEIC format because nothing could convert them. */
  heicCount?: number | null;
}

export interface OutputAccessCheck {
  path: string;
  resolvedPath: string;
  /** Where the export will really go: the chosen folder, or a new one inside it. */
  exportPath: string;
  /** The file or folder from an earlier export that this one replaces. */
  replaces?: string | null;
  writable: boolean;
  checkedAt: string;
  detail: string;
  error?: string | null;
}

export interface DiagnosticRunRequest extends BuiltCommand {
  eventId?: string;
}

export interface DiagnosticRunResult {
  command: string;
  stdout: string;
  stderr: string;
  exitCode?: number | null;
  success: boolean;
  startedAt: string;
  completedAt: string;
  /** Empty when the log could not be written. */
  logPath: string;
}

export type ProcessOutputKind = "export" | "diagnostic";

export type ProcessOutputStream = "stdout" | "stderr";

export interface ProcessOutputEvent {
  eventId: string;
  kind: ProcessOutputKind;
  stream: ProcessOutputStream;
  line: string;
  timestamp: string;
}

export type StoredLogKind = "export" | "diagnostic";

export interface StoredLogEntry {
  id: string;
  kind: StoredLogKind;
  fileName: string;
  path: string;
  command?: string | null;
  /** The format chosen in the app. Missing from logs written before v2. */
  format?: string | null;
  success?: boolean | null;
  cancelled?: boolean;
  exitCode?: number | null;
  startedAt?: string | null;
  completedAt?: string | null;
  outputPath?: string | null;
}

export interface StoredLogDetail {
  entry: StoredLogEntry;
  content: string;
  size: number;
  truncated: boolean;
}

export interface SupportBundleResult {
  bundlePath: string;
  manifestPath: string;
  logCount: number;
  createdAt: string;
}

export interface IphoneBackupCandidate {
  id: string;
  path: string;
  resolvedPath?: string | null;
  rootPath: string;
  source: string;
  displayName: string;
  /** The name set on the phone, when the backup says. */
  deviceName?: string | null;
  /** `null` when the backup does not say. */
  encrypted?: boolean | null;
  lastModified?: number | null;
  relocated: boolean;
}

export type ValidationIssueField = keyof ExportOptions | "executablePath" | "backupPassword";

export interface ValidationIssue {
  field: ValidationIssueField;
  message: string;
}

export interface ExporterRelease {
  version: string;
  releaseUrl: string;
  publishedAt?: string;
}

export interface SystemSnapshot {
  os: string;
  arch: string;
  family: string;
  default_exporter_name: string;
  executable_path?: string | null;
  /** Opened from inside its ZIP file, so nothing it saves next to itself would last. */
  inside_zip?: boolean;
}

export interface ExporterProbe {
  found: boolean;
  path?: string | null;
  version?: string | null;
  raw_version_output?: string | null;
  error?: string | null;
  managed?: boolean;
  source?: string;
}

export interface ManagedExporterState {
  installRoot: string;
  activePath?: string | null;
  activeVersion?: string | null;
  installedVersions: string[];
  error?: string | null;
}

export interface ManagedInstallResult {
  release: ExporterRelease;
  assetName: string;
  binaryPath: string;
  cachePath: string;
  cacheStatus: "downloaded" | "reused";
  probe: ExporterProbe;
  state: ManagedExporterState;
}

export interface ManagedActivationResult {
  probe: ExporterProbe;
  state: ManagedExporterState;
}
