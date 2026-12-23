import { describe, expect, it } from "vitest";
import { describeStoredLog, filterStoredLogs, logStatus, sortStoredLogs } from "./logs";
import type { StoredLogEntry } from "./types";

const pages: StoredLogEntry = {
  id: "export:2",
  kind: "export",
  fileName: "export-run-2.log",
  path: "C:/logs/export-run-2.log",
  command: "imessage-exporter -f html",
  success: true,
  exitCode: 0,
  startedAt: "2",
  completedAt: "3",
  outputPath: "~/imessage_export",
};

const checkUp: StoredLogEntry = {
  ...pages,
  id: "diagnostic:1",
  kind: "diagnostic",
  fileName: "diagnostic-run-1.log",
  command: "imessage-exporter -d",
  success: false,
  startedAt: "1",
  outputPath: null,
};

const ids = (logs: StoredLogEntry[]) => logs.map((log) => log.id);

describe("stored logs", () => {
  it("lists the newest first, even when a start time is missing", () => {
    const undated = { ...pages, id: "export:0", startedAt: null };

    expect(ids(sortStoredLogs([undated, checkUp, pages]))).toEqual([
      "export:2",
      "diagnostic:1",
      "export:0",
    ]);
  });

  it.each([
    ["imessage-exporter -f html -o out", "Web pages"],
    ["imessage-exporter -f txt -o out", "Plain text"],
    ["ChatExportMate structured export: Spenlio finance CSV", "Spenlio CSV"],
    ["ChatExportMate structured export: Spenlio CSV by sender", "Spenlio CSV per sender"],
    [null, "Export"],
  ])("names the run behind %j", (command, name) => {
    expect(describeStoredLog({ ...pages, command })).toBe(name);
  });

  it("knows a full spreadsheet from the text export behind it", () => {
    const text = { ...pages, command: "imessage-exporter -f txt -o out" };

    expect(describeStoredLog({ ...text, format: "txt" })).toBe("Plain text");
    expect(describeStoredLog({ ...text, format: "csv" })).toBe("Spreadsheet");
  });

  it("tells a stopped run from a failed one", () => {
    expect(logStatus(pages)).toBe("saved");
    expect(logStatus({ ...pages, success: false, cancelled: true })).toBe("stopped");
    expect(logStatus({ ...pages, success: false })).toBe("failed");
    expect(logStatus({ ...pages, success: null })).toBe("unknown");
  });

  it("searches names, results and paths, and needs every word to match", () => {
    const logs = [pages, checkUp];

    expect(filterStoredLogs(logs, "   ")).toEqual(logs);
    expect(ids(filterStoredLogs(logs, "Web"))).toEqual(["export:2"]);
    expect(ids(filterStoredLogs(logs, "check-up failed"))).toEqual(["diagnostic:1"]);
    expect(ids(filterStoredLogs(logs, "imessage_export"))).toEqual(["export:2"]);
    expect(filterStoredLogs(logs, "check-up imessage_export")).toEqual([]);
  });
});
