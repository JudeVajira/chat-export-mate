import { describe, expect, it } from "vitest";
import { daysInRange } from "../domain/exporter/dateRange";
import { defaultExportOptions } from "../domain/exporter/defaults";
import type { ExportOptions } from "../domain/exporter/types";
import type { StepId } from "../wizard/steps";
import { sampleMessages } from "./samples";
import { sceneFor, type StageView } from "./scene";

const now = new Date(2026, 11, 23, 9, 0);
const messages = sampleMessages(now);
const at = (step: StepId): StageView => ({ kind: "step", step });

function scene(view: StageView, changes: Partial<ExportOptions> = {}, spenlio = false) {
  return sceneFor(view, { ...defaultExportOptions, ...changes }, messages, spenlio);
}

const ids = (result: ReturnType<typeof scene>) => result.rows.map((row) => row.message.id);

describe("stage scenes", () => {
  it("shows the phone until the first question is answered, whatever the format", () => {
    expect(scene({ kind: "welcome" }, { format: "csv" }).surface).toBe("phone");
    expect(scene(at("source"), { format: "txt" }).surface).toBe("phone");
  });

  it.each([
    [{ format: "html" }, "page"],
    [{ format: "txt" }, "text"],
    [{ format: "csv", csvLayout: "transcriptLines" }, "sheet"],
    [{ format: "csv", csvLayout: "spenlioCombined" }, "finance"],
    [{ format: "csv", csvLayout: "spenlioBySender" }, "senders"],
  ] as const)("shows %j as %s", (changes, surface) => {
    expect(scene(at("format"), changes).surface).toBe(surface);
  });

  it("puts only business texts in the Spenlio layouts, like the real export", () => {
    for (const csvLayout of ["spenlioCombined", "spenlioBySender"] as const) {
      const { rows } = scene(at("format"), { format: "csv", csvLayout });
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => row.message.business)).toBe(true);
    }
  });

  it("keeps each sender's rows together in the per-sender layout", () => {
    const { rows } = scene(at("format"), { format: "csv", csvLayout: "spenlioBySender" });
    const senders = rows.map((row) => row.message.from);
    const runs = senders.filter((sender, index) => sender !== senders[index - 1]);

    expect(runs).toHaveLength(new Set(senders).size);
  });

  it("fades left-out messages while dates are chosen, then drops them", () => {
    const lastMonth = { dateRange: "lastMonth", ...daysInRange("lastMonth", now) } as const;
    const choosing = scene(at("range"), lastMonth);

    expect(choosing.rows.filter((row) => !row.leftOut).map((row) => row.message.id)).toEqual([
      "camera",
      "works",
    ]);
    expect(ids(choosing)).toContain("frame");
    expect(ids(scene(at("save"), lastMonth))).toEqual(["camera", "works"]);
  });

  it("leaves photos out when they won't be copied", () => {
    expect(ids(scene(at("format")))).toContain("photo");
    expect(ids(scene(at("format"), { copyMethod: "disabled" }))).not.toContain("photo");
    expect(scene(at("format"), { copyMethod: "disabled" }).makes).toBe("One page per conversation");
  });

  it("opens, fills and closes the folder", () => {
    expect(scene(at("range")).folder).toBeNull();
    expect(scene(at("save")).folder).toBe("open");
    expect(scene({ kind: "running" }).folder).toBe("filling");
    expect(scene({ kind: "saved" }).folder).toBe("closed");
    expect(scene({ kind: "failed" }).folder).toBe("failed");
    // Stopping is a choice, not a problem.
    expect(scene({ kind: "stopped" }).folder).toBe("open");
  });

  it("never dates a sample message on a day that hasn't come", () => {
    for (const today of [new Date(2026, 0, 1, 9), new Date(2026, 2, 2, 9), now]) {
      const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
      for (const message of sampleMessages(today)) {
        expect(message.date.getTime()).toBeLessThan(tomorrow.getTime());
      }
    }
  });
});
