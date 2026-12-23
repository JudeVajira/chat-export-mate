import { FolderSearch, RefreshCw } from "lucide-react";
import { appName } from "../../appEdition";
import { backupName, backupPath } from "../../domain/exporter/backups";
import { parentPath } from "../../domain/exporter/paths";
import type { ExportOptions, IphoneBackupCandidate } from "../../domain/exporter/types";
import type { Backups } from "../../hooks/useBackups";
import { Choice, ChoiceGroup } from "../../ui/Choice";
import { More } from "../../ui/More";
import { PathRow } from "../../ui/PathRow";
import { Steps } from "../../ui/Steps";
import { BackupGuide } from "../guides";

const backupDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function SourceStep({
  canReadMac,
  backups,
  fileManager,
  guideOpen,
  onOpenPath,
  onMac,
  onPickDatabase,
  options,
  update,
}: {
  /** This is a Mac, so its own messages can be read without a backup. */
  canReadMac: boolean;
  backups: Backups;
  fileManager: string;
  /** Someone came here to find out how to make a backup. */
  guideOpen: boolean;
  onOpenPath: (path: string) => void;
  onMac: boolean;
  onPickDatabase: () => void;
  options: ExportOptions;
  update: (changes: Partial<ExportOptions>) => void;
}) {
  const { selected } = backups;
  const readsMac = options.platform === "macOS";
  const path = options.databasePath ?? "";
  const nothingFound = backups.backups.length === 0 && !canReadMac;
  const needsFirstBackup = nothingFound && !backups.scanning && selected.state === "none";

  return (
    <>
      {backups.backups.length > 0 || canReadMac ? (
        <ChoiceGroup label="Where your messages are">
          {canReadMac ? (
            <Choice
              checked={readsMac}
              detail="The Messages app on this computer"
              name="source"
              onChoose={() =>
                update({ platform: "macOS", databasePath: "", encryptedBackup: false })
              }
            >
              This Mac
            </Choice>
          ) : null}
          {backups.backups.map((backup) => (
            <Choice
              checked={!readsMac && path === backupPath(backup)}
              detail={describeBackup(backup)}
              key={backup.id}
              name="source"
              onChoose={() => backups.choose(backup)}
            >
              {backupName(backup)}
            </Choice>
          ))}
        </ChoiceGroup>
      ) : null}

      {nothingFound && backups.scanning ? (
        <p className="quiet-note" role="status">
          <RefreshCw aria-hidden="true" className="spin" />
          Looking for backups on this computer…
        </p>
      ) : null}

      {backups.folderProblem ? (
        <p className="problem" role="status">
          {backups.folderProblem}
        </p>
      ) : null}

      {selected.state === "missing" ? (
        <div className="problem" role="status">
          <p>The backup you used last time isn&apos;t here any more:</p>
          <code>{selected.path}</code>
          <p>
            Is it on a USB drive? Plug it in and press <strong>Look again</strong>. If not,{" "}
            {nothingFound ? "press" : "pick another one above, or press"}{" "}
            <strong>How to make a new backup</strong>.
          </p>
        </div>
      ) : null}

      {path && selected.state !== "missing" ? (
        <PathRow
          fileManager={fileManager}
          onOpen={() => onOpenPath(readsMac ? parentPath(path) : path)}
          path={path}
        />
      ) : null}

      {!readsMac && selected.state === "ready" && selected.backup.encrypted == null ? (
        <label className="check">
          <input
            checked={options.encryptedBackup}
            onChange={(event) => update({ encryptedBackup: event.currentTarget.checked })}
            type="checkbox"
          />
          This backup has a password
        </label>
      ) : null}

      {needsFirstBackup ? (
        <>
          {backups.searches > 0 ? (
            <p className="problem" role="status">
              Still no backup here. Is {onMac ? "Finder" : "Apple Devices"} still copying? Wait until it
              says it&apos;s done, then press <strong>Look again</strong>.
            </p>
          ) : null}
          <p className="step-callout">
            There is no iPhone backup on this computer yet. Here&apos;s how to make one:
          </p>
          <BackupGuide onMac={onMac} />
        </>
      ) : null}

      {nothingFound ? null : (
        <div className="step-actions">
          <button className="soft-button" onClick={() => void backups.chooseFolder()} type="button">
            <FolderSearch aria-hidden="true" />
            Choose another folder
          </button>
          {canReadMac && readsMac ? (
            <button className="soft-button" onClick={onPickDatabase} type="button">
              Choose a chat.db file
            </button>
          ) : null}
          <button
            className="soft-button"
            disabled={backups.scanning}
            onClick={() => void backups.lookAgain()}
            type="button"
          >
            <RefreshCw aria-hidden="true" className={backups.scanning ? "spin" : undefined} />
            Look again
          </button>
        </div>
      )}

      {readsMac ? (
        <More label="Let this app read your messages">
          <div className="guide">
            <p>Macs keep messages private until you say otherwise. You only do this once.</p>
            <Steps
              items={[
                "Open System Settings, then “Privacy & Security”, then “Full Disk Access”.",
                `Turn on “${appName}”.`,
                "Close this app and open it again.",
              ]}
            />
          </div>
        </More>
      ) : null}

      {!needsFirstBackup && !(nothingFound && backups.scanning) ? (
        <More label="How to make a new backup" startOpen={guideOpen}>
          <BackupGuide onMac={onMac} />
        </More>
      ) : null}
    </>
  );
}

function describeBackup(backup: IphoneBackupCandidate): string {
  return [
    backup.lastModified ? `Backed up ${backupDate.format(backup.lastModified)}` : "iPhone backup",
    backup.encrypted ? "has a password" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
