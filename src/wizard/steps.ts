import type { AppEdition } from "../appEdition";
import { backupName, type SelectedBackup } from "../domain/exporter/backups";
import { issuesFor } from "../domain/exporter/commandBuilder";
import { describeDays } from "../domain/exporter/dateRange";
import { pathBasename } from "../domain/exporter/paths";
import type {
  DateRange,
  ExportOptions,
  OutputAccessCheck,
  ValidationIssue,
} from "../domain/exporter/types";

export type StepId = "source" | "format" | "range" | "save";

/** Everything the wizard needs to know to describe a step or hold it back. */
export interface StepFacts {
  options: ExportOptions;
  issues: ValidationIssue[];
  backup: SelectedBackup;
  folder: OutputAccessCheck | null;
}

export const stepNames: Record<StepId, string> = {
  source: "Messages",
  format: "Format",
  range: "Dates",
  save: "Save",
};

export const rangeNames: Record<Exclude<DateRange, "custom">, string> = {
  all: "Everything",
  thisMonth: "This month",
  lastMonth: "Last month",
  thisYear: "This year",
};

/** The Spenlio edition only makes finance files, so it never asks about the format. */
export function stepsFor(edition: AppEdition): StepId[] {
  return edition === "spenlio" ? ["source", "range", "save"] : ["source", "format", "range", "save"];
}

/** What someone chose in a step, short enough to read at a glance. */
export function answerFor(step: StepId, { options, backup }: StepFacts): string | null {
  switch (step) {
    case "source":
      if (options.platform === "macOS") {
        return options.databasePath ? pathBasename(options.databasePath) : "This Mac";
      }
      return backup.state === "ready" ? backupName(backup.backup) : null;
    case "format":
      return formatAnswer(options);
    case "range": {
      const days =
        options.dateRange === "custom" ? describeDays(options) : rangeNames[options.dateRange];
      const people = options.conversationFilter?.trim();
      return people ? `${days}, ${people}` : days;
    }
    case "save":
      return options.outputPath ? `To ${pathBasename(options.outputPath)}` : null;
  }
}

/** The one thing to sort out before moving past a step, or `null` when it is ready. */
export function blockerFor(step: StepId, { options, issues, backup, folder }: StepFacts): string | null {
  switch (step) {
    case "source":
      if (options.platform === "iOS") {
        if (backup.state === "none") {
          return "Choose a backup first.";
        }
        if (backup.state === "checking") {
          return "Still checking that backup. One moment.";
        }
        if (backup.state === "missing") {
          return "That backup isn't there any more. Choose another one.";
        }
      }
      return issuesFor(issues, "databasePath")[0] ?? null;
    case "format":
      return issuesFor(issues, "customName")[0] ?? null;
    case "range":
      if (options.dateRange === "custom" && !options.startDate && !options.endDate) {
        return "Pick a first day, a last day or both.";
      }
      return issuesFor(issues, "startDate")[0] ?? issuesFor(issues, "endDate")[0] ?? null;
    case "save":
      return (
        issuesFor(issues, "outputPath")[0] ??
        (folder?.writable === false ? "Files can't be saved there. Choose another folder." : null) ??
        issuesFor(issues, "backupPassword")[0] ??
        null
      );
  }
}

/** Returning visitors go straight to the last step unless an earlier answer no longer works. */
export function landingStep(steps: StepId[], facts: StepFacts): StepId {
  return steps.find((step) => step === "save" || blockerFor(step, facts) !== null) ?? steps[0];
}

function formatAnswer({ format, csvLayout }: ExportOptions): string {
  if (format !== "csv") {
    return format === "html" ? "Web pages" : "Plain text";
  }
  if (csvLayout === "transcriptLines") {
    return "Spreadsheet";
  }
  return csvLayout === "spenlioBySender" ? "Spenlio, per sender" : "Spenlio CSV";
}
