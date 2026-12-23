import { useCallback, useEffect, useRef, useState } from "react";
import { editionDefaultOptions, enforceEditionOptions } from "../appEdition";
import {
  normalizeLocalPathForDisplay,
  normalizeOptionalLocalPathForDisplay,
} from "../domain/exporter/paths";
import { alignSourcePlatformToHost } from "../domain/exporter/platformDefaults";
import { restoreExportOptions } from "../domain/exporter/preferences";
import type { ExportOptions, SystemSnapshot } from "../domain/exporter/types";
import {
  getSystemSnapshot,
  loadExportPreferences,
  saveExportPreferences,
} from "../services/tauriBridge";
import type { Notify } from "./useToasts";

const SAVE_DELAY = 500;

export type OptionChanges =
  | Partial<ExportOptions>
  | ((current: ExportOptions) => Partial<ExportOptions>);

/** Restores the last choices on launch and saves every change after that. */
export function useExportOptions(notify: Notify) {
  const [options, setOptions] = useState(editionDefaultOptions);
  const [snapshot, setSnapshot] = useState<SystemSnapshot | null>(null);
  const saved = useRef<ExportOptions | null>(null);

  useEffect(() => {
    let active = true;

    void (async () => {
      const [host, preferences] = await Promise.all([
        getSystemSnapshot(),
        loadExportPreferences().catch((error) => {
          notify("Your earlier answers couldn't be read, so this starts fresh.", error);
          return null;
        }),
      ]);
      if (!active) {
        return;
      }

      const restored = tidyOptions(
        alignSourcePlatformToHost(restoreExportOptions(editionDefaultOptions(), preferences), host),
      );
      saved.current = restored;
      setOptions(restored);
      setSnapshot(host);
    })().catch((error) => notify("Something went wrong while starting. Close the app and open it again.", error));

    return () => {
      active = false;
    };
  }, [notify]);

  useEffect(() => {
    if (!saved.current || saved.current === options) {
      return undefined;
    }

    const timeout = window.setTimeout(() => {
      saved.current = options;
      void saveExportPreferences(options).catch((error) =>
        notify("Your answers couldn't be remembered for next time. Exporting still works.", error),
      );
    }, SAVE_DELAY);
    return () => window.clearTimeout(timeout);
  }, [notify, options]);

  const update = useCallback((changes: OptionChanges) => {
    setOptions((current) => {
      const next = tidyOptions({
        ...current,
        ...(typeof changes === "function" ? changes(current) : changes),
      });
      const same = (Object.keys(next) as Array<keyof ExportOptions>).every(
        (key) => next[key] === current[key],
      );
      return same ? current : next;
    });
  }, []);

  return { options, update, snapshot };
}

function tidyOptions(options: ExportOptions): ExportOptions {
  return enforceEditionOptions({
    ...options,
    outputPath: normalizeLocalPathForDisplay(options.outputPath),
    databasePath: normalizeOptionalLocalPathForDisplay(options.databasePath),
    attachmentRoot: normalizeOptionalLocalPathForDisplay(options.attachmentRoot),
  });
}
