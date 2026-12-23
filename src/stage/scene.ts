import { isWithinDays } from "../domain/exporter/dateRange";
import type { ExportOptions } from "../domain/exporter/types";
import type { StepId } from "../wizard/steps";
import type { SampleMessage } from "./samples";

/** What the messages are currently shown on. */
export type Surface = "phone" | "page" | "text" | "sheet" | "finance" | "senders";
export type FolderState = "open" | "filling" | "closed" | "failed";

export type StageView =
  | { kind: "welcome" }
  | { kind: "step"; step: StepId }
  | { kind: "running" }
  | { kind: "saved" | "stopped" | "failed" };

export interface SceneRow {
  message: SampleMessage;
  /** Shown faintly: the chosen dates leave it out. */
  leftOut: boolean;
}

export interface Scene {
  surface: Surface;
  folder: FolderState | null;
  rows: SceneRow[];
  /** What the export writes, in plain words. */
  makes: string;
}

const phoneMessages = ["card", "camera", "works", "photo", "film", "frame"];
const spenlioPhoneMessages = ["refund", "card", "salary", "film", "bill"];
const conversation = ["newyear", "camera", "works", "photo", "film", "frame"];
const everything = ["newyear", "camera", "works", "card", "salary", "film", "bill", "frame"];
const business = ["refund", "card", "salary", "bill"];

export function sceneFor(
  view: StageView,
  options: ExportOptions,
  messages: SampleMessage[],
  spenlioEdition: boolean,
): Scene {
  const onPhone = view.kind === "welcome" || (view.kind === "step" && view.step === "source");
  const surface = onPhone ? "phone" : surfaceFor(options);
  const choosingDates = view.kind === "step" && view.step === "range";

  const rows = messageIds(surface, spenlioEdition)
    .map((id) => messages.find((message) => message.id === id))
    .filter((message) => message !== undefined)
    .filter((message) => !message.photo || showsPhotos(surface, options))
    .map((message) => ({
      message,
      leftOut: !onPhone && !isWithinDays(message.date, options),
    }))
    // While the dates are being chosen, left-out messages stay in view to show the effect.
    .filter((row) => choosingDates || !row.leftOut);

  return { surface, folder: folderFor(view), rows, makes: describeFiles(options) };
}

function surfaceFor({ format, csvLayout }: ExportOptions): Surface {
  if (format !== "csv") {
    return format === "html" ? "page" : "text";
  }
  if (csvLayout === "transcriptLines") {
    return "sheet";
  }
  return csvLayout === "spenlioBySender" ? "senders" : "finance";
}

function messageIds(surface: Surface, spenlioEdition: boolean): string[] {
  switch (surface) {
    case "phone":
      return spenlioEdition ? spenlioPhoneMessages : phoneMessages;
    case "sheet":
      return everything;
    case "finance":
      return business;
    case "senders":
      return [...business].sort((left, right) => Number(left === "bill") - Number(right === "bill"));
    default:
      return conversation;
  }
}

function showsPhotos(surface: Surface, options: ExportOptions): boolean {
  return surface === "phone" || (surface !== "sheet" && options.copyMethod !== "disabled");
}

function folderFor(view: StageView): FolderState | null {
  switch (view.kind) {
    case "step":
      return view.step === "save" ? "open" : null;
    case "running":
      return "filling";
    case "saved":
      return "closed";
    case "stopped":
      return "open";
    case "failed":
      return "failed";
    default:
      return null;
  }
}

function describeFiles(options: ExportOptions): string {
  const photos = options.copyMethod === "disabled" ? "" : ", plus photos and files";
  switch (surfaceFor(options)) {
    case "page":
      return `One page per conversation${photos}`;
    case "text":
      return `One text file per conversation${photos}`;
    case "sheet":
      return "chatexportmate-transcript-lines.csv";
    case "senders":
      return "spenlio-sms-export-by-sender, one CSV each";
    default:
      return "spenlio-sms-export.csv";
  }
}
