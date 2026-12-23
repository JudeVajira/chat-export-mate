import type { ProcessOutputEvent, ProcessOutputKind } from "./types";

export const OUTPUT_LINE_LIMIT = 50;

/** Lines imessage-exporter prints on healthy runs, which say nothing about what went wrong. */
const notices =
  /converter found|^\s*decrypt(ing|ed) ios backup|^\s*encrypted ios backup detected|^\s*\[\d+\/\d+\] (deriving|resolving|decrypting)|^\s*unable to build contacts index|^\s*continuing without contact names|^\s*building cache|^\s*\[\d+\/\d+\] caching|^\s*cache built/iu;

/** Leaves the lines that matter when explaining a failure. */
export function withoutNotices(output: string): string {
  return output
    .split(/\r?\n/u)
    .filter((line) => !notices.test(line))
    .join("\n")
    .trim();
}

export function appendOutputLines(
  lines: ProcessOutputEvent[],
  added: ProcessOutputEvent[],
  limit = OUTPUT_LINE_LIMIT,
): ProcessOutputEvent[] {
  return added.length === 0 ? lines : [...lines, ...added].slice(-limit);
}

export function createProcessEventId(kind: ProcessOutputKind): string {
  return `${kind}-${crypto.randomUUID()}`;
}

/** The newest thing worth reporting, in plain words. Tools print blank lines and rules too. */
export function latestStatus(lines: ProcessOutputEvent[]): string | null {
  const line = lines.findLast(
    (event) => /\p{L}/u.test(event.line) && !/converter found|contact/iu.test(event.line),
  )?.line;
  if (!line) {
    return null;
  }
  if (/\bios backup\b|backup keys|messages database/iu.test(line)) {
    return "Unlocking your backup";
  }
  if (/\bcach(e|ing)\b/iu.test(line)) {
    return "Getting conversations and people ready";
  }
  if (/^\s*writing .* footers/iu.test(line)) {
    return "Finishing up";
  }
  if (/^\s*(exporting to|estimated export size)\b/iu.test(line)) {
    return "Writing your files";
  }
  return line.replace(/^\s*\[\d+\/\d+\]\s*/u, "").trim();
}
