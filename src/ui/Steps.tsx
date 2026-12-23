import type { ReactNode } from "react";

/**
 * Numbered instructions, one small thing at a time. Words in “curly quotes” are what someone
 * should look for on screen, so they stand out.
 */
export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="how-to">
      {items.map((item, index) => (
        <li key={index}>{typeof item === "string" ? <Instruction text={item} /> : item}</li>
      ))}
    </ol>
  );
}

function Instruction({ text }: { text: string }) {
  return text
    .split(/“([^”]+)”/u)
    .map((part, index) => (index % 2 === 1 ? <strong key={index}>{part}</strong> : part));
}
