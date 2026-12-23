import { forAnswers, nothingMatched, translateExporterError, type FriendlyError } from "./errors";
import type { ExportOptions, ExportRunResult } from "./types";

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
  /** `outputPath` is empty when it was stopped before anything could be written. */
  | { kind: "stopped"; outputPath: string | null }
  | { kind: "failed"; error: FriendlyError; logPath?: string };

export function describeRun(
  result: ExportRunResult,
  options: Pick<ExportOptions, "conversationFilter" | "csvLayout" | "dateRange" | "format">,
): RunOutcome {
  const failed = (error: FriendlyError): RunOutcome => ({
    kind: "failed",
    error: forAnswers(error, options),
    logPath: result.logPath,
  });

  if (result.success && result.conversationCount === 0) {
    return failed(nothingMatched);
  }

  if (result.success) {
    const perSender = options.format === "csv" && options.csvLayout === "spenlioBySender";
    return {
      kind: "saved",
      // These files have a folder of their own. An older combined file may sit next to it.
      outputPath: (perSender && result.csvPath) || result.outputPath,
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
