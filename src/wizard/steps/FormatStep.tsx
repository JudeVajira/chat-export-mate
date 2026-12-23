import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { FolderSearch } from "lucide-react";
import { useState } from "react";
import { usesStructuredCsvExport } from "../../domain/exporter/commandBuilder";
import { defaultExportOptions } from "../../domain/exporter/defaults";
import type {
  AttachmentCopyMethod,
  CsvExportLayout,
  ExportFormat,
  ExportOptions,
} from "../../domain/exporter/types";
import { Choice, ChoiceGroup } from "../../ui/Choice";
import { More } from "../../ui/More";
import { PathRow } from "../../ui/PathRow";
import { leave, settle } from "../../ui/motion";

const formats: Array<{ value: ExportFormat; label: string; detail: string }> = [
  { value: "html", label: "Web pages", detail: "Looks like your chats and opens in any browser" },
  { value: "txt", label: "Plain text", detail: "Simple files that open on any computer" },
  { value: "csv", label: "Spreadsheet", detail: "Rows to sort and search, or to use in Spenlio" },
];

export const csvLayouts: Array<{ value: CsvExportLayout; label: string; detail: string }> = [
  { value: "transcriptLines", label: "Every message", detail: "All conversations, text only" },
  {
    value: "spenlioCombined",
    label: "Spenlio CSV",
    detail: "Only texts from businesses, like your bank",
  },
  {
    value: "spenlioBySender",
    label: "Spenlio CSV per sender",
    detail: "The same, with a file for each business",
  },
];

const copyMethods: Array<{ value: AttachmentCopyMethod; label: string }> = [
  { value: "full", label: "Copy and convert so they open anywhere" },
  { value: "basic", label: "Copy, converting photos only" },
  { value: "clone", label: "Copy without converting" },
  { value: "disabled", label: "Leave them out" },
];

interface FormatStepProps {
  fileManager: string;
  onOpenPath: (path: string) => void;
  onPickAttachments: () => void;
  options: ExportOptions;
  update: (changes: Partial<ExportOptions>) => void;
}

export function FormatStep(props: FormatStepProps) {
  const { options, update } = props;

  return (
    <>
      <ChoiceGroup label="Format">
        {formats.map((format) => (
          <Choice
            checked={options.format === format.value}
            detail={format.detail}
            key={format.value}
            name="format"
            onChoose={() => update({ format: format.value })}
          >
            {format.label}
          </Choice>
        ))}
      </ChoiceGroup>

      <AnimatePresence initial={false}>
        {options.format === "csv" ? (
          <m.div
            animate={{ height: "auto", opacity: 1, transition: settle }}
            className="follow-up"
            exit={{ height: 0, opacity: 0, transition: leave }}
            initial={{ height: 0, opacity: 0 }}
            key="layouts"
          >
            <p className="follow-up-title">What goes in it?</p>
            <CsvLayouts layouts={csvLayouts} options={options} update={update} />
          </m.div>
        ) : null}
      </AnimatePresence>

      {!usesStructuredCsvExport(options) ? <FormatOptions {...props} /> : null}
    </>
  );
}

export function CsvLayouts({
  layouts,
  options,
  update,
}: {
  layouts: typeof csvLayouts;
  options: ExportOptions;
  update: (changes: Partial<ExportOptions>) => void;
}) {
  return (
    <ChoiceGroup compact label="Spreadsheet contents">
      {layouts.map((layout) => (
        <Choice
          checked={options.csvLayout === layout.value}
          detail={layout.detail}
          key={layout.value}
          name="csv-layout"
          onChoose={() => update({ csvLayout: layout.value })}
        >
          {layout.label}
        </Choice>
      ))}
    </ChoiceGroup>
  );
}

type Signature = "me" | "name" | "number";

function FormatOptions({
  fileManager,
  onOpenPath,
  onPickAttachments,
  options,
  update,
}: FormatStepProps) {
  const copiesFiles = options.format !== "csv";
  const movedPhotos = copiesFiles && options.platform === "macOS" ? options.attachmentRoot : "";
  const [naming, setNaming] = useState(Boolean(options.customName));
  const signature: Signature = options.useCallerId
    ? "number"
    : naming || options.customName
      ? "name"
      : "me";

  function sign(next: Signature) {
    setNaming(next === "name");
    update({
      useCallerId: next === "number",
      customName: next === "name" ? options.customName : "",
    });
  }

  return (
    <More
      changed={[
        copiesFiles && options.copyMethod === "disabled" ? "no photos" : "",
        movedPhotos ? "photos from another folder" : "",
        options.customName ? `signed “${options.customName}”` : "",
        options.useCallerId ? "signed with your number" : "",
        options.format === "html" && options.noLazyImages ? "ready to print" : "",
      ].filter(Boolean)}
      label={
        options.format === "html"
          ? "Photos, names and printing"
          : copiesFiles
            ? "Photos and names"
            : "How your messages are signed"
      }
    >
      {copiesFiles ? (
        <label className="field">
          <span>Photos and files</span>
          <select
            onChange={(event) =>
              update({ copyMethod: event.currentTarget.value as AttachmentCopyMethod })
            }
            value={options.copyMethod}
          >
            {copyMethods.map((method) => (
              <option key={method.value} value={method.value}>
                {method.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <label className="field">
        <span>Your messages are signed</span>
        <select onChange={(event) => sign(event.currentTarget.value as Signature)} value={signature}>
          <option value="me">Me</option>
          <option value="name">With a name…</option>
          <option value="number">With your number or email</option>
        </select>
      </label>
      {signature === "name" ? (
        <label className="field">
          <span>Name</span>
          <input
            maxLength={60}
            onChange={(event) => update({ customName: event.currentTarget.value })}
            value={options.customName ?? defaultExportOptions.customName}
          />
        </label>
      ) : null}

      {options.format === "html" ? (
        <label className="check">
          <input
            checked={options.noLazyImages}
            onChange={(event) => update({ noLazyImages: event.currentTarget.checked })}
            type="checkbox"
          />
          Load every photo at once, for printing
        </label>
      ) : null}

      {movedPhotos ? (
        <div className="field">
          <span>Folder with the photos and files</span>
          <PathRow fileManager={fileManager} onOpen={() => onOpenPath(movedPhotos)} path={movedPhotos}>
            <button className="link-button" onClick={onPickAttachments} type="button">
              Change
            </button>
            <button
              className="link-button"
              onClick={() => update({ attachmentRoot: "" })}
              type="button"
            >
              Use the normal folder
            </button>
          </PathRow>
        </div>
      ) : copiesFiles && options.platform === "macOS" ? (
        <button className="soft-button" onClick={onPickAttachments} type="button">
          <FolderSearch aria-hidden="true" />
          Photos were moved to another folder
        </button>
      ) : null}
    </More>
  );
}
