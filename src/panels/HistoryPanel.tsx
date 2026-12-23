import { ChevronRight, FileText, FolderOpen, Search } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import {
  describeStoredLog,
  filterStoredLogs,
  logStatus,
  logTimestamp,
  sortStoredLogs,
  type LogStatus,
} from "../domain/exporter/logs";
import { describeSeconds, secondsBetween } from "../domain/exporter/runOutcome";
import type { StoredLogEntry } from "../domain/exporter/types";
import type { ExporterTool } from "../hooks/useExporterTool";
import { getStoredLogDetail } from "../services/tauriBridge";
import { Overlay } from "../ui/Overlay";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const SEARCH_FROM = 6;

const statusNames: Record<LogStatus, string> = {
  saved: "Saved",
  stopped: "Stopped",
  failed: "Didn't finish",
  unknown: "Unknown result",
};

export function HistoryPanel({
  logs,
  notices,
  onClose,
  onOpenPath,
  open,
  problem,
  tool,
}: {
  logs: StoredLogEntry[] | null;
  notices: ReactNode;
  onClose: () => void;
  onOpenPath: (path: string) => void;
  open: boolean;
  /** Why the past exports can't be listed. */
  problem: string | null;
  tool: ExporterTool;
}) {
  const notCollected = tool.message?.task === "bundle" ? tool.message : null;
  const [query, setQuery] = useState("");
  const sorted = useMemo(() => sortStoredLogs(logs ?? []), [logs]);
  const shown = useMemo(() => filterStoredLogs(sorted, query), [sorted, query]);

  return (
    <Overlay
      footer={
        <>
          <div aria-live="polite">
            {notCollected ? (
              <div className="problem">
                <p>{notCollected.text}</p>
                {notCollected.details ? <pre>{notCollected.details}</pre> : null}
              </div>
            ) : (
              <p>Getting help? Put the records in one folder, look through them, then share it yourself.</p>
            )}
          </div>
          <button
            className="soft-button"
            disabled={tool.task === "bundle"}
            onClick={() => void tool.bundleLogs()}
            type="button"
          >
            <FolderOpen aria-hidden="true" />
            Collect records
          </button>
        </>
      }
      kind="drawer"
      lead="Every export leaves a record on this computer."
      notices={notices}
      onClose={onClose}
      open={open}
      title="History"
    >
      {sorted.length >= SEARCH_FROM ? (
        <label className="search">
          <Search aria-hidden="true" />
          <input
            aria-label="Search history"
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder="Search"
            type="search"
            value={query}
          />
        </label>
      ) : null}
      {problem ? (
        <div className="problem" role="status">
          <p>Your past exports couldn&apos;t be listed. Close this panel and open it again.</p>
          <pre>{problem}</pre>
        </div>
      ) : logs === null ? null : shown.length === 0 ? (
        <p className="empty">{sorted.length === 0 ? "Nothing exported yet." : "Nothing matches that."}</p>
      ) : (
        <ul className="history">
          {shown.map((log) => (
            <HistoryRow key={log.id} log={log} onOpenPath={onOpenPath} />
          ))}
        </ul>
      )}
    </Overlay>
  );
}

function HistoryRow({
  log,
  onOpenPath,
}: {
  log: StoredLogEntry;
  onOpenPath: (path: string) => void;
}) {
  const [content, setContent] = useState<string | null>(null);
  const status = logStatus(log);
  const timestamp = logTimestamp(log);
  const { outputPath } = log;

  async function load() {
    try {
      const detail = await getStoredLogDetail(log);
      setContent(detail.truncated ? `${detail.content}\n… open the file to read the rest.` : detail.content);
    } catch (error) {
      setContent(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <li>
      <details onToggle={(event) => event.currentTarget.open && content === null && void load()}>
        <summary>
          <ChevronRight aria-hidden="true" />
          <span className="history-what">
            <strong>{describeStoredLog(log)}</strong>
            <span>
              {timestamp ? when.format(timestamp) : "Unknown time"}
              {status === "saved"
                ? `, took ${describeSeconds(secondsBetween(log.startedAt, log.completedAt))}`
                : ""}
            </span>
          </span>
          <span className={`history-status history-status--${status}`}>
            {log.kind === "diagnostic" && status === "saved" ? "Passed" : statusNames[status]}
          </span>
        </summary>
        <div className="history-detail">
          <div className="path-actions">
            {outputPath ? (
              <button className="link-button" onClick={() => onOpenPath(outputPath)} type="button">
                <FolderOpen aria-hidden="true" />
                Open the export
              </button>
            ) : null}
            <button className="link-button" onClick={() => onOpenPath(log.path)} type="button">
              <FileText aria-hidden="true" />
              Open the record
            </button>
          </div>
          <pre>{content ?? "Loading…"}</pre>
        </div>
      </details>
    </li>
  );
}
