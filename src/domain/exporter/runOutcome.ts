import { forAllDates, nothingMatched, translateExporterError, type FriendlyError } from "./errors";
import type { DateRange, ExportRunResult } from "./types";

export type RunOutcome =
  | {
      kind: "saved";
      outputPath: string;
      logPath: string;
      seconds: number;
      rowCount: number | null;
      fileCount: number | null;
      senderCount: number | null;
      conversationCount: number | null;
      heicCount: number;
    }
  | { kind: "stopped"; outputPath: string }
  | { kind: "failed"; error: FriendlyError; logPath?: string };

export function describeRun(result: ExportRunResult, dateRange: DateRange): RunOutcome {
  const failed = (error: FriendlyError): RunOutcome => ({
    kind: "failed",
    error: dateRange === "all" ? forAllDates(error) : error,
    logPath: result.logPath,
  });

  if (result.success && result.conversationCount === 0) {
    return failed(nothingMatched);
  }

  if (result.success) {
    return {
      kind: "saved",
      outputPath: result.outputPath,
      logPath: result.logPath,
      seconds: secondsBetween(result.startedAt, result.completedAt),
      rowCount: result.rowCount ?? null,
      fileCount: result.fileCount ?? null,
      senderCount: result.senderCount ?? null,
      conversationCount: result.conversationCount ?? null,
      heicCount: result.heicCount ?? 0,
    };
  }

  if (result.cancelled) {
    return { kind: "stopped", outputPath: result.outputPath };
  }

  return failed(translateExporterError(result.stderr || result.stdout));
}

/** "2 min 5 s". */
export function describeSeconds(seconds: number): string {
  if (seconds < 1) {
    return "under a second";
  }

  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  return minutes > 0 ? `${minutes} min ${whole % 60} s` : `${whole} s`;
}

export function secondsBetween(startedAt?: string | null, completedAt?: string | null): number {
  const seconds = (Number(completedAt) - Number(startedAt)) / 1000;
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
}
