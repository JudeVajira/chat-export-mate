import { describe, expect, it } from "vitest";
import { validateExportOptions } from "../domain/exporter/commandBuilder";
import { defaultExportOptions } from "../domain/exporter/defaults";
import type { SelectedBackup } from "../domain/exporter/backups";
import type { ExportOptions } from "../domain/exporter/types";
import { answerFor, blockerFor, landingStep, stepsFor, type StepFacts } from "./steps";

const ready: SelectedBackup = {
  state: "ready",
  backup: {
    id: "1",
    path: "C:/Backup/1",
    rootPath: "C:/Backup",
    source: "Apple Devices",
    displayName: "iPhone backup",
    deviceName: "Sam's iPhone",
    relocated: false,
  },
};

function facts(changes: Partial<ExportOptions> = {}, rest: Partial<StepFacts> = {}): StepFacts {
  const options: ExportOptions = {
    ...defaultExportOptions,
    platform: "iOS",
    databasePath: "C:/Backup/1",
    outputPath: "C:/Users/Sam/Messages",
    ...changes,
  };
  return {
    options,
    issues: validateExportOptions("imessage-exporter", options),
    backup: ready,
    folder: null,
    ...rest,
  };
}

const steps = stepsFor("general");

describe("wizard steps", () => {
  it("skips the format question in the Spenlio edition", () => {
    expect(steps).toEqual(["source", "format", "range", "save"]);
    expect(stepsFor("spenlio")).toEqual(["source", "range", "save"]);
  });

  it("answers each step in a few words", () => {
    expect(steps.map((step) => answerFor(step, facts()))).toEqual([
      "Sam's iPhone",
      "Web pages",
      "Everything",
      "To Messages",
    ]);
    expect(answerFor("source", facts({}, { backup: { state: "none" } }))).toBeNull();
    expect(answerFor("source", facts({ platform: "macOS", databasePath: "" }))).toBe("This Mac");
    expect(answerFor("range", facts({ dateRange: "lastMonth", conversationFilter: "Maya" }))).toBe(
      "Last month, Maya",
    );
  });

  it.each([
    ["transcriptLines", "Spreadsheet"],
    ["spenlioCombined", "Spenlio CSV"],
    ["spenlioBySender", "Spenlio, per sender"],
  ] as const)("names the %s layout", (csvLayout, answer) => {
    expect(answerFor("format", facts({ format: "csv", csvLayout }))).toBe(answer);
  });

  it("holds the first step until there is a backup to read", () => {
    const blocker = (backup: SelectedBackup) => blockerFor("source", facts({}, { backup }));

    expect(blocker({ state: "none" })).toBe("Choose a backup first.");
    expect(blocker({ state: "checking" })).toContain("Still checking");
    expect(blocker({ state: "missing", path: "E:/gone" })).toContain("isn't there any more");
    expect(blocker(ready)).toBeNull();
  });

  it("asks for at least one day when choosing dates", () => {
    expect(blockerFor("range", facts({ dateRange: "custom" }))).toBe("Pick a first day, a last day or both.");
    expect(blockerFor("range", facts({ dateRange: "custom", startDate: "2026-11-01" }))).toBeNull();
    expect(
      blockerFor(
        "range",
        facts({ dateRange: "custom", startDate: "2026-11-02", endDate: "2026-11-01" }),
      ),
    ).toContain("The last day is before the first day.");
  });

  it("checks the folder and then the password before saving", () => {
    const encrypted = { encryptedBackup: true };
    const folder = {
      path: "",
      resolvedPath: "",
      exportPath: "",
      writable: false,
      checkedAt: "",
      detail: "",
    };

    expect(blockerFor("save", facts())).toBeNull();
    expect(blockerFor("save", facts(encrypted))).toBe("Type the password for this backup first.");
    expect(blockerFor("save", facts(encrypted, { folder }))).toContain("can't be saved there");
    expect(blockerFor("save", facts({ ...encrypted, outputPath: "" }, { folder }))).toBe(
      "Choose a folder to save to.",
    );
  });

  it("lands returning visitors on the last step, or on the first answer that broke", () => {
    expect(landingStep(steps, facts())).toBe("save");
    expect(landingStep(steps, facts({}, { backup: { state: "missing", path: "E:/gone" } }))).toBe(
      "source",
    );
    expect(landingStep(steps, facts({ dateRange: "custom" }))).toBe("range");
    // The password is never saved, so asking for it belongs to the last step anyway.
    expect(landingStep(steps, facts({ encryptedBackup: true }))).toBe("save");
  });
});
