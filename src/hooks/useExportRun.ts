import { useCallback, useEffect, useRef, useState } from "react";
import { buildExporterCommand, usesStructuredCsvExport } from "../domain/exporter/commandBuilder";
import { rollDateRange } from "../domain/exporter/dateRange";
import { folderProblem, toolProblem, translateExporterError } from "../domain/exporter/errors";
import {
  appendOutputLines,
  createProcessEventId,
  latestStatus,
} from "../domain/exporter/processOutput";
import { describeRun, type RunOutcome } from "../domain/exporter/runOutcome";
import type {
  ExportOptions,
  OutputAccessCheck,
  ProcessOutputEvent,
} from "../domain/exporter/types";
import type { ExporterTool } from "./useExporterTool";
import { cancelRun, executeExporter, subscribeToProcessOutput } from "../services/tauriBridge";

export type RunPhase =
  | { kind: "idle" }
  | { kind: "running"; startedAt: number; doing: "tool" | "export"; stopping: boolean }
  | { kind: "finished"; outcome: RunOutcome };

/** Long exports print thousands of lines; showing them ten times a second is plenty. */
const OUTPUT_INTERVAL = 100;

export function useExportRun({
  options,
  password,
  tool,
  checkFolder,
  onFinished,
}: {
  options: ExportOptions;
  password: string;
  tool: Pick<ExporterTool, "detect" | "install" | "downloadable">;
  checkFolder: () => Promise<OutputAccessCheck>;
  onFinished: () => void;
}) {
  const [phase, setPhase] = useState<RunPhase>({ kind: "idle" });
  const [lines, setLines] = useState<ProcessOutputEvent[]>([]);
  const eventId = useRef<string | null>(null);
  const stopper = useRef(new AbortController());
  /** Set at once, unlike `phase`, so two starts can never overlap. */
  const busy = useRef(false);

  useEffect(() => {
    let waiting: ProcessOutputEvent[] = [];
    let timer: number | undefined;
    let unsubscribe: (() => void) | undefined;
    let mounted = true;

    void subscribeToProcessOutput((event) => {
      if (event.eventId !== eventId.current) {
        return;
      }
      waiting = appendOutputLines(waiting, [event]);
      timer ??= window.setTimeout(() => {
        timer = undefined;
        const added = waiting;
        waiting = [];
        setLines((current) => appendOutputLines(current, added));
      }, OUTPUT_INTERVAL);
    }).then(
      (stop) => {
        if (mounted) {
          unsubscribe = stop;
        } else {
          stop();
        }
      },
      // Exports work without live output.
      () => undefined,
    );

    return () => {
      mounted = false;
      window.clearTimeout(timer);
      unsubscribe?.();
    };
  }, []);

  async function run(options: ExportOptions, stopped: AbortSignal): Promise<RunOutcome> {
    let executablePath = "";
    if (!usesStructuredCsvExport(options)) {
      try {
        // Look every time. An antivirus program may have taken the tool away since the app opened.
        let probe = await unlessStopped(stopped, tool.detect());
        if (!probe.found) {
          setDoing("tool");
          probe = await unlessStopped(stopped, tool.install());
        }
        executablePath = probe.path ?? "";
      } catch (error) {
        if (stopped.aborted) {
          return { kind: "stopped", outputPath: null };
        }
        return { kind: "failed", error: toolProblem(error, tool.downloadable) };
      }
      setDoing("export");
    }

    const folder = await checkFolder();
    if (!folder.writable) {
      return { kind: "failed", error: folderProblem(folder.error ?? folder.detail) };
    }
    if (stopped.aborted) {
      return { kind: "stopped", outputPath: null };
    }

    eventId.current = createProcessEventId("export");
    return describeRun(
      await executeExporter({
        ...buildExporterCommand(executablePath, { ...options, outputPath: folder.exportPath }),
        eventId: eventId.current,
        outputPath: folder.exportPath,
        platform: options.platform,
        sourcePath: options.databasePath,
        startDate: options.startDate,
        endDate: options.endDate,
        conversationFilter: options.conversationFilter,
        backupPassword:
          options.platform === "iOS" && options.encryptedBackup ? password : undefined,
      }),
      options,
    );
  }

  function setDoing(doing: "tool" | "export") {
    setPhase((current) => (current.kind === "running" ? { ...current, doing } : current));
  }

  /** `changes` are answers that were changed in the same click, which `options` lacks so far. */
  async function start(changes: Partial<ExportOptions> = {}) {
    if (busy.current) {
      return;
    }

    busy.current = true;
    stopper.current = new AbortController();
    setLines([]);
    setPhase({ kind: "running", startedAt: Date.now(), doing: "export", stopping: false });

    let outcome: RunOutcome;
    try {
      // The app may have been open since last month, so work out "This month" again.
      outcome = await run(rollDateRange({ ...options, ...changes }), stopper.current.signal);
    } catch (error) {
      outcome = {
        kind: "failed",
        error: translateExporterError(error instanceof Error ? error.message : String(error)),
      };
    }
    eventId.current = null;
    busy.current = false;
    setPhase({ kind: "finished", outcome });
    onFinished();
  }

  const stop = useCallback(() => {
    stopper.current.abort();
    setPhase((current) => (current.kind === "running" ? { ...current, stopping: true } : current));
    if (eventId.current) {
      void stopRun(eventId.current);
    }

    // The run may be so new that the desktop side doesn't know it yet, so ask until it listens.
    async function stopRun(id: string) {
      while (eventId.current === id && !(await cancelRun(id).catch(() => true))) {
        await new Promise((resolve) => window.setTimeout(resolve, 100));
      }
    }
  }, []);

  const reset = useCallback(() => setPhase({ kind: "idle" }), []);

  return { phase, status: latestStatus(lines), start, stop, reset };
}

/** Lets go of work that can't be interrupted, such as a download, as soon as Stop is pressed. */
function unlessStopped<T>(stopped: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    work.then(resolve, reject);
    stopped.throwIfAborted();
    stopped.addEventListener("abort", () => reject(stopped.reason), { once: true });
  });
}
