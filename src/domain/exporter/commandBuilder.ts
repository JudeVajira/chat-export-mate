import type { BuiltCommand, ExportOptions, ExportRuntimeSecrets, ValidationIssue } from "./types";
import { nextDay, parseDay } from "./dateRange";
import { normalizeLocalPathForDisplay } from "./paths";

export function validateExportOptions(
  executablePath: string,
  options: ExportOptions,
  runtimeSecrets: ExportRuntimeSecrets = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const structuredCsvExport = usesStructuredCsvExport(options);

  if (!executablePath.trim() && !structuredCsvExport) {
    issues.push({
      field: "executablePath",
      message: "The export tool is not set up yet.",
    });
  }

  if (!options.outputPath.trim()) {
    issues.push({
      field: "outputPath",
      message: "Choose a folder to save to.",
    });
  }

  const sourcePath = options.databasePath?.trim();
  if (!sourcePath && options.platform === "iOS") {
    issues.push({
      field: "databasePath",
      message: "Choose an iPhone backup to continue.",
    });
  }

  if (sourcePath && options.platform === "macOS" && !isChatDatabasePath(sourcePath)) {
    issues.push({
      field: "databasePath",
      message: "Choose a file called chat.db, or pick This Mac.",
    });
  }

  if (sourcePath && options.platform === "iOS" && isChatDatabasePath(sourcePath)) {
    issues.push({
      field: "databasePath",
      message: "That's a file from a Mac. Choose an iPhone backup instead.",
    });
  }

  if (options.platform === "iOS" && options.encryptedBackup && !runtimeSecrets.backupPassword?.trim()) {
    issues.push({
      field: "backupPassword",
      message: "Type the password for this backup first.",
    });
  }

  const parsedStartDate = parseDay(options.startDate);
  const parsedEndDate = parseDay(options.endDate);

  if (options.startDate && !parsedStartDate) {
    issues.push({
      field: "startDate",
      message: "The first day isn't a real date. Pick it from the calendar.",
    });
  }

  if (options.endDate && !parsedEndDate) {
    issues.push({
      field: "endDate",
      message: "The last day isn't a real date. Pick it from the calendar.",
    });
  }

  if (parsedStartDate && parsedEndDate && parsedStartDate > parsedEndDate) {
    issues.push({
      field: "endDate",
      message: "The last day is before the first day. Swap them round.",
    });
  }

  if (options.customName?.trim() && options.useCallerId) {
    issues.push({
      field: "customName",
      message: "Use either a name or your phone number, not both.",
    });
  }

  return issues;
}

export function usesStructuredCsvExport(options: Pick<ExportOptions, "format" | "csvLayout">): boolean {
  return options.format === "csv" && options.csvLayout !== "transcriptLines";
}

export function buildExporterCommand(
  executablePath: string,
  options: ExportOptions,
): BuiltCommand {
  const exporterFormat = options.format === "csv" ? "txt" : options.format;
  const args: string[] = [
    "-f",
    exporterFormat,
    "-o",
    normalizeLocalPathForDisplay(options.outputPath),
    "-c",
    // The spreadsheet only holds text, so copying photos for it would waste time and space.
    options.format === "csv" ? "disabled" : options.copyMethod,
    "-a",
    options.platform,
  ];

  pushPathValue(args, "-p", options.databasePath);
  if (options.platform === "macOS") {
    pushPathValue(args, "-r", options.attachmentRoot);
  }
  pushValue(args, "-s", options.startDate);
  // The exporter stops at the start of this day, so ask for the day after the last one we want.
  pushValue(args, "-e", nextDay(options.endDate));
  pushValue(args, "-t", options.conversationFilter);
  pushValue(args, "-m", options.customName);

  if (options.useCallerId) {
    args.push("-i");
  }

  if (options.noLazyImages) {
    args.push("-l");
  }

  if (options.ignoreDiskWarning) {
    args.push("-b");
  }

  if (options.noProgress) {
    args.push("--no-progress");
  }

  return {
    executablePath,
    args,
    displayCommand: formatDisplayCommand(executablePath, args),
    requestedFormat: options.format,
    exporterFormat,
    csvLayout: options.csvLayout,
  };
}

export function buildDiagnosticCommand(
  executablePath: string,
  options: ExportOptions,
): BuiltCommand {
  const args = ["-d", "-a", options.platform];

  pushPathValue(args, "-p", options.databasePath);
  if (options.platform === "macOS") {
    pushPathValue(args, "-r", options.attachmentRoot);
  }

  return {
    executablePath,
    args,
    displayCommand: formatDisplayCommand(executablePath, args),
    requestedFormat: options.format,
    exporterFormat: options.format === "html" ? "html" : "txt",
  };
}

export function formatDisplayCommand(executablePath: string, args: string[]): string {
  return [executablePath, ...args].map(quoteForDisplay).join(" ");
}

function pushValue(args: string[], flag: string, value?: string): void {
  const trimmed = value?.trim();
  if (trimmed) {
    args.push(flag, trimmed);
  }
}

function pushPathValue(args: string[], flag: string, value?: string): void {
  pushValue(args, flag, value ? normalizeLocalPathForDisplay(value) : value);
}

function isChatDatabasePath(value: string): boolean {
  const normalized = value.trim().toLowerCase().replace(/\\/gu, "/");
  return normalized === "chat.db" || normalized.endsWith("/chat.db");
}

function quoteForDisplay(value: string): string {
  if (!value) {
    return "\"\"";
  }

  if (!/[\s"']/u.test(value)) {
    return value;
  }

  return `"${value.replace(/\\/gu, "\\\\").replace(/"/gu, "\\\"")}"`;
}

export function issuesFor(issues: ValidationIssue[], field: ValidationIssue["field"]): string[] {
  return issues.filter((issue) => issue.field === field).map((issue) => issue.message);
}
