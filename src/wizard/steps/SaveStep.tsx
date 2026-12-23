import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { buildExporterCommand, usesStructuredCsvExport } from "../../domain/exporter/commandBuilder";
import { pathBasename } from "../../domain/exporter/paths";
import type { ExportOptions } from "../../domain/exporter/types";
import type { ExporterTool } from "../../hooks/useExporterTool";
import type { OutputFolder } from "../../hooks/useOutputFolder";
import { More } from "../../ui/More";
import { PathRow } from "../../ui/PathRow";
import { PasswordHelp } from "../guides";
import { CsvLayouts, csvLayouts } from "./FormatStep";

export function SaveStep({
  fileManager,
  folder,
  onMakeBackup,
  onOpenPath,
  onPasswordChange,
  onPickFolder,
  options,
  password,
  spenlioEdition,
  tool,
  update,
}: {
  fileManager: string;
  folder: OutputFolder;
  onMakeBackup: () => void;
  onOpenPath: (path: string) => void;
  onPasswordChange: (password: string) => void;
  onPickFolder: () => void;
  options: ExportOptions;
  password: string;
  spenlioEdition: boolean;
  tool: ExporterTool;
  update: (changes: Partial<ExportOptions>) => void;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const runsTool = !usesStructuredCsvExport(options);
  const needsPassword = options.platform === "iOS" && options.encryptedBackup;
  const exportPath = folder.access?.exportPath ?? folder.path;

  return (
    <>
      <PathRow fileManager={fileManager} onOpen={() => onOpenPath(folder.path)} path={folder.path}>
        <button className="link-button" onClick={onPickFolder} type="button">
          Change
        </button>
      </PathRow>
      {folder.access?.writable === false ? (
        <div className="problem" role="status">
          <p>
            This computer won&apos;t let the app save there. Press the button, open Downloads, make a
            new folder and pick it.
          </p>
          <button className="soft-button" onClick={onPickFolder} type="button">
            Choose another folder
          </button>
        </div>
      ) : exportPath !== folder.path ? (
        <p className="step-note" role="status">
          There are already files here, so your messages get their own folder inside:{" "}
          <strong>{pathBasename(exportPath)}</strong>
        </p>
      ) : folder.access?.replaces ? (
        <p className="step-note" role="status">
          This replaces the <strong>{folder.access.replaces}</strong> already in that folder.
        </p>
      ) : null}

      {spenlioEdition ? (
        <CsvLayouts
          layouts={csvLayouts.filter((layout) => layout.value !== "transcriptLines")}
          options={options}
          update={update}
        />
      ) : null}

      {needsPassword ? (
        <div className="field">
          <label htmlFor="backup-password">Backup password</label>
          <div className="input-group">
            <input
              aria-describedby="backup-password-hint"
              autoComplete="off"
              data-autofocus="first"
              id="backup-password"
              onChange={(event) => onPasswordChange(event.currentTarget.value)}
              spellCheck={false}
              type={showPassword ? "text" : "password"}
              value={password}
            />
            <button
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="icon-button"
              onClick={() => setShowPassword((shown) => !shown)}
              type="button"
            >
              {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </button>
          </div>
          <p className="field-hint" id="backup-password-hint">
            Someone made this up when they turned on backups, so it may differ from the phone&apos;s
            passcode. It is only used now and never saved.
          </p>
          <PasswordHelp onMakeBackup={onMakeBackup} />
        </div>
      ) : null}

      {runsTool && tool.probe?.found === false ? (
        <p className="step-note">
          {tool.downloadable
            ? "The first time, the app downloads a small helper from GitHub, so you need to be online. Your messages stay on this computer."
            : "This computer needs its own export tool. Press Export tool at the top to choose yours, or go back to Format and pick a Spenlio CSV, which doesn't need one."}
        </p>
      ) : null}

      {runsTool ? (
        <More
          changed={options.ignoreDiskWarning ? ["free space not checked"] : []}
          label="Behind the scenes"
        >
          <label className="check">
            <input
              checked={options.ignoreDiskWarning}
              onChange={(event) => update({ ignoreDiskWarning: event.currentTarget.checked })}
              type="checkbox"
            />
            Export even if there might not be enough free space
          </label>
          <div className="command">
            <span>The command this runs</span>
            <code>
              {
                buildExporterCommand(tool.executablePath, { ...options, outputPath: exportPath })
                  .displayCommand
              }
            </code>
          </div>
        </More>
      ) : null}
    </>
  );
}
