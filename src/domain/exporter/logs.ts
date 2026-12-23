import type { StoredLogEntry } from "./types";

export type LogStatus = "saved" | "stopped" | "failed" | "unknown";

export function sortStoredLogs(logs: StoredLogEntry[]): StoredLogEntry[] {
  return [...logs].sort(
    (left, right) =>
      logTimestamp(right) - logTimestamp(left) || right.fileName.localeCompare(left.fileName),
  );
}

export function filterStoredLogs(logs: StoredLogEntry[], query: string): StoredLogEntry[] {
  const terms = query.toLowerCase().split(/\s+/u).filter(Boolean);
  return terms.length === 0
    ? logs
    : logs.filter((log) => {
        const text = searchText(log);
        return terms.every((term) => text.includes(term));
      });
}

export function logStatus(log: StoredLogEntry): LogStatus {
  if (log.success) {
    return "saved";
  }
  if (log.cancelled) {
    return "stopped";
  }
  return log.success === false ? "failed" : "unknown";
}

/** Says what a run made, going by the command it recorded. */
export function describeStoredLog(log: StoredLogEntry): string {
  if (log.kind === "diagnostic") {
    return "Check-up";
  }

  const command = log.command ?? "";
  if (/structured export/iu.test(command)) {
    return /sender/iu.test(command) ? "Spenlio CSV per sender" : "Spenlio CSV";
  }

  if (log.format === "csv") {
    return "Spreadsheet";
  }
  const format = log.format ?? /(?:^|\s)-f\s+(\w+)/u.exec(command)?.[1];
  return format === "html" ? "Web pages" : format === "txt" ? "Plain text" : "Export";
}

export function logTimestamp(log: StoredLogEntry): number {
  const timestamp = Number(log.startedAt);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function searchText(log: StoredLogEntry): string {
  return [describeStoredLog(log), logStatus(log), log.fileName, log.command, log.outputPath]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}
