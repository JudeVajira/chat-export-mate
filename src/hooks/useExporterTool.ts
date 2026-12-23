import { useCallback, useEffect, useRef, useState } from "react";
import { buildDiagnosticCommand } from "../domain/exporter/commandBuilder";
import { defaultExecutablePath } from "../domain/exporter/defaults";
import { translateExporterError } from "../domain/exporter/errors";
import { canDownloadExporter, isUpdateAvailable } from "../domain/exporter/release";
import type {
  ExportOptions,
  ExporterProbe,
  ExporterRelease,
  ManagedExporterState,
  SystemSnapshot,
} from "../domain/exporter/types";
import {
  activateManagedExporterVersion,
  checkLatestExporterRelease,
  clearCustomExporterPath,
  createSupportBundle,
  detectExporter,
  getExporterManagementState,
  installLatestExporter,
  openLocalPath,
  runExporterDiagnostics,
  selectExporterBinary,
  setCustomExporterPath,
} from "../services/tauriBridge";

export type ToolTask = "install" | "release" | "switch" | "custom" | "check-up" | "bundle";

export interface ToolMessage {
  tone: "good" | "bad";
  text: string;
  details?: string;
}

/** What a button in a panel led to. */
export interface ToolOutcome extends ToolMessage {
  task: ToolTask;
}

/** What to try when a button in the panel doesn't work. The cause is shown underneath. */
const whatToDo: Record<ToolTask, string> = {
  install:
    "That didn't work. Check that this computer is online, then try again. If it still fails, an antivirus program may be blocking the tool.",
  release: "GitHub didn't answer. Check that this computer is online, then try again.",
  switch: "That version doesn't start any more. The one you were using hasn't changed.",
  custom: "That file isn't a working imessage-exporter. Choose another one.",
  "check-up": "The test couldn't start. Close this app, open it again and try once more.",
  bundle: "The records couldn't be collected. Close this app, open it again and try once more.",
};

const emptyState: ManagedExporterState = {
  installRoot: "",
  activePath: null,
  activeVersion: null,
  installedVersions: [],
};

/**
 * Looks after imessage-exporter, which writes the web page and text exports. Editions that never
 * run it pass `enabled: false`, so they never look for it or go online.
 */
export function useExporterTool({
  enabled,
  snapshot,
}: {
  enabled: boolean;
  snapshot: SystemSnapshot | null;
}) {
  const [probe, setProbe] = useState<ExporterProbe | null>(null);
  const [managed, setManaged] = useState(emptyState);
  const [release, setRelease] = useState<ExporterRelease | null>(null);
  const [task, setTask] = useState<ToolTask | null>(null);
  const [message, setMessage] = useState<ToolOutcome | null>(null);
  const active = enabled && snapshot !== null;

  useEffect(() => {
    if (!active) {
      return;
    }

    // Each answer arrives on its own, so a slow connection never holds up the rest.
    detectExporter().then(setProbe, () => undefined);
    getExporterManagementState().then(setManaged, () => undefined);
    checkLatestExporterRelease().then(setRelease, () => undefined);
  }, [active]);

  const run = useCallback(async (name: ToolTask, work: () => Promise<ToolMessage | null>) => {
    setTask(name);
    setMessage(null);
    try {
      const outcome = await work();
      setMessage(outcome && { ...outcome, task: name });
    } catch (error) {
      setMessage({
        task: name,
        tone: "bad",
        text: whatToDo[name],
        details: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setTask(null);
    }
  }, []);

  const detect = useCallback(async () => {
    const found = await detectExporter();
    setProbe(found);
    return found;
  }, []);

  /**
   * Downloads and checks the tool. Rejects when that fails, so an export can explain why. Asking
   * again while it is busy, such as after stopping an export, waits for the same download.
   */
  const installing = useRef<Promise<ExporterProbe> | null>(null);
  const install = useCallback(() => {
    installing.current ??= installLatestExporter()
      .then((result) => {
        setRelease(result.release);
        setProbe(result.probe);
        setManaged(result.state);
        return result.probe;
      })
      .finally(() => {
        installing.current = null;
      });
    return installing.current;
  }, []);

  return {
    probe,
    managed,
    release,
    task,
    message,
    updateAvailable: isUpdateAvailable(probe?.version, release?.version),
    downloadable: snapshot !== null && canDownloadExporter(snapshot),
    executablePath: probe?.path ?? defaultExecutablePath,
    detect,
    install,
    installNow: () =>
      run("install", async () => {
        const installed = await install();
        return { tone: "good", text: `Version ${installed.version ?? ""} is ready to use.` };
      }),
    checkRelease: () =>
      run("release", async () => {
        const latest = await checkLatestExporterRelease();
        setRelease(latest);
        return isUpdateAvailable(probe?.version, latest.version)
          ? null
          : { tone: "good", text: `The latest version is ${latest.version}.` };
      }),
    switchVersion: (version: string) =>
      run("switch", async () => {
        const result = await activateManagedExporterVersion(version);
        setProbe(result.probe);
        setManaged(result.state);
        return { tone: "good", text: `Now using version ${version}.` };
      }),
    chooseCustom: () =>
      run("custom", async () => {
        const path = await selectExporterBinary();
        if (!path) {
          return null;
        }
        const next = await setCustomExporterPath(path);
        setProbe(next);
        return { tone: "good", text: `Now using your file, version ${next.version ?? "unknown"}.` };
      }),
    forgetCustom: () =>
      run("custom", async () => {
        setProbe(await clearCustomExporterPath());
        return { tone: "good", text: "Your file is no longer used." };
      }),
    checkUp: (options: ExportOptions) =>
      run("check-up", async () => {
        if (options.platform === "iOS" && options.encryptedBackup) {
          return {
            tone: "good",
            text: "Your backup has a password, and this test can't type one. Saving your messages will ask for it.",
          };
        }
        const result = await runExporterDiagnostics(
          buildDiagnosticCommand(probe?.path ?? defaultExecutablePath, options),
        );
        if (result.success) {
          return {
            tone: "good",
            text: "The tool can read your messages.",
            details: result.stdout.trim() || undefined,
          };
        }
        const problem = translateExporterError(result.stderr || result.stdout);
        return {
          tone: "bad",
          text: `${problem.title}. ${problem.explanation}`,
          details: problem.rawDetails,
        };
      }),
    bundleLogs: () =>
      run("bundle", async () => {
        const bundle = await createSupportBundle();
        await openLocalPath(bundle.bundlePath);
        return null;
      }),
  };
}

export type ExporterTool = ReturnType<typeof useExporterTool>;
