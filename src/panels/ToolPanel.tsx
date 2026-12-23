import {
  describeProbeSource,
  getActivatableManagedVersions,
  getInstallActionLabel,
  isCustomExporterProbe,
} from "../domain/exporter/manager";
import type { ReactNode } from "react";
import type { ExportOptions } from "../domain/exporter/types";
import type { ExporterTool, ToolTask } from "../hooks/useExporterTool";
import { Overlay } from "../ui/Overlay";
import { PathRow } from "../ui/PathRow";

const working: Record<ToolTask, string> = {
  install: "Downloading and checking the tool…",
  release: "Asking GitHub for the latest version…",
  switch: "Checking that version…",
  custom: "Checking that file…",
  "check-up": "Asking the tool to read your messages…",
  bundle: "Collecting records…",
};

export function ToolPanel({
  fileManager,
  notices,
  onClose,
  onOpenPath,
  open,
  options,
  tool,
}: {
  fileManager: string;
  notices: ReactNode;
  onClose: () => void;
  onOpenPath: (path: string) => void;
  open: boolean;
  options: ExportOptions;
  tool: ExporterTool;
}) {
  const { managed, message, probe, release, task, updateAvailable } = tool;
  const otherVersions = getActivatableManagedVersions(managed);
  const busy = task !== null;

  return (
    <Overlay
      kind="drawer"
      notices={notices}
      lead="imessage-exporter writes the web pages, plain text and full spreadsheet. The Spenlio layouts don't use it."
      onClose={onClose}
      open={open}
      title="Export tool"
    >
      <section className="tool-now">
        <h2>
          {probe === null
            ? "Looking for the tool…"
            : probe.found
              ? `Version ${probe.version ?? "unknown"}`
              : "Not installed yet"}
        </h2>
        <p>
          {probe?.found
            ? describeProbeSource(probe)
            : "It downloads by itself with the first export that needs it."}
          {updateAvailable && release ? ` Version ${release.version} is out.` : ""}
        </p>
        {probe?.path ? (
          <PathRow fileManager={fileManager} onOpen={() => onOpenPath(folderOf(probe.path ?? ""))} path={probe.path} />
        ) : null}
        <div className="step-actions">
          {tool.downloadable && probe ? (
            <button
              className={updateAvailable || !probe.found ? "primary-button" : "soft-button"}
              disabled={busy}
              onClick={() => void tool.installNow()}
              type="button"
            >
              {getInstallActionLabel(probe, updateAvailable)}
            </button>
          ) : null}
          <button className="soft-button" disabled={busy} onClick={() => void tool.checkRelease()} type="button">
            Look for updates
          </button>
          <button
            className="soft-button"
            disabled={busy || !probe?.found}
            onClick={() => void tool.checkUp(options)}
            type="button"
          >
            Test it with my messages
          </button>
        </div>
        <div aria-live="polite">
          {task ? <p className="quiet-note">{working[task]}</p> : null}
          {!task && message && message.task !== "bundle" ? (
            <div className={message.tone === "bad" ? "problem" : "good-news"}>
              <p>{message.text}</p>
              {message.details ? <pre>{message.details}</pre> : null}
            </div>
          ) : null}
        </div>
      </section>

      <section>
        <h2>Use a different one</h2>
        {otherVersions.length > 0 ? (
          <div className="tool-row">
            <span>Go back to an earlier version</span>
            <span className="tool-versions">
              {otherVersions.map((version) => (
                <button
                  className="soft-button"
                  disabled={busy}
                  key={version}
                  onClick={() => void tool.switchVersion(version)}
                  type="button"
                >
                  {version}
                </button>
              ))}
            </span>
          </div>
        ) : null}
        <div className="tool-row">
          <span>Use an imessage-exporter you already have</span>
          {probe && isCustomExporterProbe(probe) ? (
            <button className="soft-button" disabled={busy} onClick={() => void tool.forgetCustom()} type="button">
              Stop using my file
            </button>
          ) : (
            <button className="soft-button" disabled={busy} onClick={() => void tool.chooseCustom()} type="button">
              Choose file
            </button>
          )}
        </div>
      </section>
    </Overlay>
  );
}

function folderOf(path: string): string {
  return path.replace(/[\\/][^\\/]+$/u, "");
}
