import { rollDateRange } from "./dateRange";
import type { CsvExportLayout, DateRange, ExportOptions, ExportPreferences } from "./types";
import { normalizeLocalPathForDisplay } from "./paths";

const defaultCsvLayout: CsvExportLayout = "spenlioCombined";

export function createExportPreferences(
  options: ExportOptions,
  savedAt = new Date().toISOString(),
): ExportPreferences {
  return {
    schemaVersion: 1,
    options: normalizeExportOptions(options),
    savedAt,
  };
}

/** Restores saved options. "Last month" means last month today, not the month it was saved in. */
export function restoreExportOptions(
  fallbackOptions: ExportOptions,
  preferences: ExportPreferences | null,
  now = new Date(),
): ExportOptions {
  return preferences
    ? rollDateRange({ ...fallbackOptions, ...normalizeExportOptions(preferences.options) }, now)
    : fallbackOptions;
}

export function coerceExportPreferences(value: unknown): ExportPreferences | null {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.options)) {
    return null;
  }

  if (typeof value.savedAt !== "string") {
    return null;
  }

  const options = coerceExportOptions(value.options);
  if (!options) {
    return null;
  }

  return {
    schemaVersion: 1,
    options,
    savedAt: value.savedAt,
  };
}

function normalizeExportOptions(options: ExportOptions): ExportOptions {
  return {
    format: options.format,
    platform: options.platform,
    outputPath: normalizeLocalPathForDisplay(options.outputPath),
    databasePath: normalizeLocalPathForDisplay(options.databasePath ?? ""),
    encryptedBackup: options.encryptedBackup ?? false,
    attachmentRoot: normalizeLocalPathForDisplay(options.attachmentRoot ?? ""),
    copyMethod: options.copyMethod,
    dateRange: options.dateRange,
    startDate: options.startDate ?? "",
    endDate: options.endDate ?? "",
    conversationFilter: options.conversationFilter ?? "",
    customName: options.customName ?? "",
    csvLayout: normalizeCsvLayout(options.csvLayout),
    useCallerId: options.useCallerId,
    noLazyImages: options.noLazyImages,
    ignoreDiskWarning: options.ignoreDiskWarning,
    noProgress: options.noProgress,
  };
}

function coerceExportOptions(value: Record<string, unknown>): ExportOptions | null {
  if (
    (value.format !== "html" && value.format !== "txt" && value.format !== "csv") ||
    (value.platform !== "macOS" && value.platform !== "iOS") ||
    (value.copyMethod !== "disabled" &&
      value.copyMethod !== "clone" &&
      value.copyMethod !== "basic" &&
      value.copyMethod !== "full")
  ) {
    return null;
  }

  const encryptedBackup = value.encryptedBackup ?? false;
  if (typeof encryptedBackup !== "boolean") {
    return null;
  }

  if (
    typeof value.outputPath !== "string" ||
    typeof value.useCallerId !== "boolean" ||
    typeof value.noLazyImages !== "boolean" ||
    typeof value.ignoreDiskWarning !== "boolean" ||
    typeof value.noProgress !== "boolean"
  ) {
    return null;
  }

  const startDate = optionalString(value.startDate);
  const endDate = optionalString(value.endDate);

  return {
    format: value.format,
    platform: value.platform,
    outputPath: normalizeLocalPathForDisplay(value.outputPath),
    databasePath: normalizeLocalPathForDisplay(optionalString(value.databasePath)),
    encryptedBackup,
    attachmentRoot: normalizeLocalPathForDisplay(optionalString(value.attachmentRoot)),
    copyMethod: value.copyMethod,
    dateRange: coerceDateRange(value.dateRange, startDate, endDate),
    startDate,
    endDate,
    conversationFilter: optionalString(value.conversationFilter),
    // Earlier versions could save both, which the export tool refuses.
    customName: value.useCallerId ? "" : optionalString(value.customName),
    csvLayout: normalizeCsvLayout(value.csvLayout),
    useCallerId: value.useCallerId,
    noLazyImages: value.noLazyImages,
    ignoreDiskWarning: value.ignoreDiskWarning,
    noProgress: value.noProgress,
  };
}

function optionalString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Settings saved before ranges had names only carry dates. */
function coerceDateRange(value: unknown, startDate: string, endDate: string): DateRange {
  if (
    value === "all" ||
    value === "thisMonth" ||
    value === "lastMonth" ||
    value === "thisYear" ||
    value === "custom"
  ) {
    return value;
  }

  return startDate || endDate ? "custom" : "all";
}

function normalizeCsvLayout(value: unknown): CsvExportLayout {
  return value === "spenlioBySender" || value === "transcriptLines"
    ? value
    : defaultCsvLayout;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
