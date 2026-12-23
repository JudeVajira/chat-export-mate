import { Check, Copy, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { describeSeconds, type RunOutcome } from "../domain/exporter/runOutcome";
import type { ExportOptions } from "../domain/exporter/types";
import type { RunPhase } from "../hooks/useExportRun";
import { PathRow } from "../ui/PathRow";
import { Steps } from "../ui/Steps";
import { PasswordHelp, PhotoHelp } from "./guides";

const number = new Intl.NumberFormat();

export function RunningView({
  phase,
  status,
}: {
  phase: Extract<RunPhase, { kind: "running" }>;
  status: string | null;
}) {
  return (
    <>
      <p aria-live="polite" className="run-status">
        {phase.stopping
          ? "Stopping…"
          : phase.doing === "tool"
            ? "Downloading the export tool and checking that it works"
            : (status ?? "Opening the backup")}
      </p>
      <p className="run-clock">
        <Elapsed since={phase.startedAt} />
      </p>
      <p className="step-note">
        Years of messages and photos can take several minutes. Keep this window open; you can use
        your computer as usual.
      </p>
    </>
  );
}

export function SavedView({
  onOpenPath,
  options,
  outcome,
}: {
  onOpenPath: (path: string) => void;
  options: ExportOptions;
  outcome: Extract<RunOutcome, { kind: "saved" }>;
}) {
  return (
    <>
      <PathRow path={outcome.outputPath} />
      <p className="step-note">{nextThingToDo(options)}</p>
      {outcome.heicCount > 0 && wantedConverting(options) ? (
        <>
          <p className="step-note">
            {count(outcome.heicCount, "photo")} kept Apple&apos;s own format, called HEIC. They are
            saved, but some programs on this computer can&apos;t show them.
          </p>
          <PhotoHelp />
        </>
      ) : null}
      {outcome.logPath ? (
        <button className="link-button" onClick={() => onOpenPath(outcome.logPath)} type="button">
          <FileText aria-hidden="true" />
          Open the record of this export
        </button>
      ) : null}
    </>
  );
}

export function StoppedView({
  fileManager,
  onOpenPath,
  outcome,
}: {
  fileManager: string;
  onOpenPath: (path: string) => void;
  outcome: Extract<RunOutcome, { kind: "stopped" }>;
}) {
  const { outputPath } = outcome;
  return outputPath ? (
    <PathRow fileManager={fileManager} onOpen={() => onOpenPath(outputPath)} path={outputPath} />
  ) : null;
}

export function FailedView({
  hints,
  onMac,
  onMakeBackup,
  onOpenPath,
  outcome,
}: {
  /** What the other buttons on this page are for. */
  hints: string[];
  onMac: boolean;
  onMakeBackup: () => void;
  onOpenPath: (path: string) => void;
  outcome: Extract<RunOutcome, { kind: "failed" }>;
}) {
  const { error, logPath } = outcome;

  return (
    <>
      <Steps items={[...((onMac && error.macSteps) || error.steps), ...hints]} />
      {error.recovery === "password" ? <PasswordHelp onMakeBackup={onMakeBackup} /> : null}
      {error.recovery === "range" || error.recovery === "source" ? (
        <div className="step-actions">
          <button className="soft-button" onClick={onMakeBackup} type="button">
            How to make a new backup
          </button>
        </div>
      ) : null}
      {error.rawDetails ? (
        <>
          <details className="more more--plain">
            <summary>For someone helping you</summary>
            <pre>{error.rawDetails}</pre>
          </details>
          <div className="step-actions">
            <CopyDetails text={`${error.title}\n\n${error.rawDetails}`} />
            {logPath ? (
              <button className="soft-button" onClick={() => onOpenPath(logPath)} type="button">
                <FileText aria-hidden="true" />
                Open the record
              </button>
            ) : null}
          </div>
        </>
      ) : null}
    </>
  );
}

function CopyDetails({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return undefined;
    }
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <button
      className="soft-button"
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
      type="button"
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      <span aria-live="polite">{copied ? "Copied" : "Copy details"}</span>
    </button>
  );
}

export function savedTitle({
  conversationCount,
  rowCount,
}: Extract<RunOutcome, { kind: "saved" }>): string {
  if (rowCount !== null) {
    return `${count(rowCount, "row")} saved`;
  }
  return conversationCount === null
    ? "Your messages are saved"
    : `${count(conversationCount, "conversation")} saved`;
}

export function savedLead({
  fileCount,
  seconds,
  senderCount,
}: Extract<RunOutcome, { kind: "saved" }>): string {
  const from = senderCount ? `From ${count(senderCount, "sender")}` : null;
  const files = fileCount && fileCount > 1 ? `${from ? "in" : "In"} ${count(fileCount, "file")}` : null;
  const facts = [from, files].filter(Boolean).join(", ");
  const time = describeSeconds(seconds);
  return facts ? `${facts}. It took ${time}.` : `It took ${time}.`;
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return (
    <time aria-label="Time so far">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </time>
  );
}

function count(amount: number, noun: string): string {
  return `${number.format(amount)} ${noun}${amount === 1 ? "" : "s"}`;
}

function wantedConverting({ copyMethod, format }: ExportOptions): boolean {
  return format !== "csv" && (copyMethod === "full" || copyMethod === "basic");
}

function nextThingToDo({ csvLayout, format }: ExportOptions): string {
  if (format === "html") {
    return "Open any page in the folder to read that conversation in your browser.";
  }
  if (format === "txt") {
    return "Open any file in the folder to read that conversation.";
  }
  switch (csvLayout) {
    case "transcriptLines":
      return "Open the file in Excel, Numbers or any spreadsheet app.";
    case "spenlioCombined":
      return "Next, open Spenlio and import the file spenlio-sms-export.csv from this folder.";
    case "spenlioBySender":
      return "Next, open Spenlio and import the files in this folder. There is one for each business.";
  }
}
