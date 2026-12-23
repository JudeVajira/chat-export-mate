import { describe, expect, it } from "vitest";
import { defaultExportOptions } from "./defaults";
import { describeRun, describeSeconds, secondsBetween } from "./runOutcome";
import type { DateRange, ExportOptions, ExportRunResult } from "./types";

const result: ExportRunResult = {
  command: "imessage-exporter -f html",
  stdout: "Done.",
  stderr: "",
  exitCode: 0,
  success: true,
  cancelled: false,
  startedAt: "1000",
  completedAt: "93000",
  logPath: "C:/logs/run.log",
  outputPath: "C:/out",
};

function asked(options: Partial<ExportOptions> = {}) {
  return { ...defaultExportOptions, ...options };
}

describe("run outcomes", () => {
  it("reports what was saved", () => {
    const counts = { rowCount: 12, fileCount: 1, senderCount: 4 };
    expect(describeRun({ ...result, ...counts, conversationCount: 3, heicCount: 7 }, asked())).toEqual({
      kind: "saved",
      outputPath: "C:/out",
      logPath: "C:/logs/run.log",
      seconds: 92,
      rowCount: 12,
      fileCount: 1,
      senderCount: 4,
      conversationCount: 3,
      heicCount: 7,
    });
  });

  it("doesn't claim success when the export tool found nothing", () => {
    expect(describeRun({ ...result, conversationCount: 0 }, asked({ dateRange: "lastMonth" }))).toMatchObject({
      kind: "failed",
      error: { title: "No messages in these dates", recovery: "range" },
    });
  });

  it("doesn't suggest wider dates to someone who asked for everything", () => {
    const empty = { ...result, conversationCount: 0 };
    const noTexts = {
      ...result,
      success: false,
      stderr: "No named business-sender SMS messages were found.",
    };

    for (const run of [empty, noTexts]) {
      expect(describeRun(run, asked())).toMatchObject({ error: { recovery: "source" } });
      expect(describeRun(run, asked({ dateRange: "custom" }))).toMatchObject({ error: { recovery: "range" } });
    }
  });

  it("tells a name without messages apart from days without messages", () => {
    const empty = { ...result, conversationCount: 0 };
    const noTexts = {
      ...result,
      success: false,
      stderr: "No named business-sender SMS messages were found.",
    };
    const mum = (run: ExportRunResult, dateRange: DateRange) =>
      describeRun(run, asked({ conversationFilter: "Mum", dateRange }));

    // The export tool found the name, or it would have refused it. Only the days are left.
    expect(mum(empty, "lastMonth")).toMatchObject({ error: { recovery: "range" } });
    for (const outcome of [mum(empty, "all"), mum(noTexts, "all"), mum(noTexts, "lastMonth")]) {
      expect(outcome).toMatchObject({ error: { recovery: "person" } });
    }
    for (const run of [empty, noTexts]) {
      expect(JSON.stringify(mum(run, "lastMonth"))).toContain("“Mum”");
    }
  });

  it("shows the folder that holds the files for each sender", () => {
    const run = { ...result, csvPath: "C:/out/spenlio-sms-export-by-sender" };

    expect(
      describeRun(run, asked({ format: "csv", csvLayout: "spenlioBySender" })),
    ).toMatchObject({ outputPath: "C:/out/spenlio-sms-export-by-sender" });
    expect(
      describeRun(run, asked({ format: "csv", csvLayout: "spenlioCombined" })),
    ).toMatchObject({ outputPath: "C:/out" });
  });

  it("doesn't call a stopped run a failure", () => {
    expect(
      describeRun({ ...result, success: false, cancelled: true, stderr: "terminated" }, asked()),
    ).toEqual({ kind: "stopped", outputPath: "C:/out" });
  });

  it("explains a failure from whichever stream has the details", () => {
    const failed = { ...result, success: false, exitCode: 1 };

    expect(describeRun({ ...failed, stderr: "invalid password" }, asked())).toMatchObject({
      kind: "failed",
      logPath: "C:/logs/run.log",
      error: { recovery: "password" },
    });
    expect(describeRun({ ...failed, stdout: "Not enough free disk space" }, asked())).toMatchObject({
      error: { recovery: "space" },
    });
  });

  it("says how long it took", () => {
    expect(describeSeconds(0.4)).toBe("under a second");
    expect(describeSeconds(8.6)).toBe("9 s");
    expect(describeSeconds(59.7)).toBe("1 min 0 s");
    expect(describeSeconds(125)).toBe("2 min 5 s");
    expect(secondsBetween("1000", "3500")).toBe(2.5);
    expect(secondsBetween(null, undefined)).toBe(0);
  });
});
