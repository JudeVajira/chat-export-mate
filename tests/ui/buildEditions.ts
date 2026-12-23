import { fileURLToPath } from "node:url";
import { build } from "vite";

export type Edition = "general" | "spenlio";

export function builtApp(edition: Edition): string {
  return fileURLToPath(new URL(`../../node_modules/.cache/ui-tests/${edition}`, import.meta.url));
}

/** Tests run against real builds of both editions, not the dev server. */
export default async function buildEditions(): Promise<void> {
  for (const edition of ["general", "spenlio"] as const) {
    await build({
      mode: edition === "spenlio" ? "spenlio" : "production",
      logLevel: "warn",
      build: { outDir: builtApp(edition), emptyOutDir: true },
    });
  }
}
