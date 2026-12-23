import { describe, expect, it } from "vitest";
import {
  appendOutputLines,
  createProcessEventId,
  latestStatus,
  OUTPUT_LINE_LIMIT,
} from "./processOutput";
import type { ProcessOutputEvent } from "./types";

describe("process output", () => {
  it("keeps only the latest lines", () => {
    const lines = output("1", "2", "3");

    expect(appendOutputLines(lines, output("4"), 2).map(({ line }) => line)).toEqual(["3", "4"]);
    expect(appendOutputLines([], output(...Array.from({ length: 80 }, String)))).toHaveLength(
      OUTPUT_LINE_LIMIT,
    );
  });

  it("returns the same list when nothing was added, so nothing re-renders", () => {
    const lines = output("1");
    expect(appendOutputLines(lines, [])).toBe(lines);
  });

  it("gives every run its own event id", () => {
    expect(createProcessEventId("export")).toMatch(/^export-/u);
    expect(createProcessEventId("export")).not.toBe(createProcessEventId("export"));
  });

  it("reports the newest line in plain words", () => {
    expect(latestStatus([])).toBeNull();
    expect(latestStatus(output("----", ""))).toBeNull();
    expect(latestStatus(output("Building cache...", "[1/4] Caching chats..."))).toBe(
      "Getting conversations and people ready",
    );
    expect(latestStatus(output("Exporting to C:/out as html..."))).toBe("Writing your files");
    expect(latestStatus(output("Writing HTML footers..."))).toBe("Finishing up");
    expect(
      latestStatus(output("No HEIC converter found, image attachments will not be converted!")),
    ).toBeNull();
    expect(latestStatus(output("[2/4] Decrypting the backup", "  ==  "))).toBe(
      "Decrypting the backup",
    );
  });
});

function output(...lines: string[]): ProcessOutputEvent[] {
  return lines.map((line) => ({
    eventId: "run-1",
    kind: "export",
    line,
    stream: "stdout",
    timestamp: "2026-06-27T10:00:00.000Z",
  }));
}
