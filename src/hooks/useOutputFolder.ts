import { useCallback, useEffect, useState } from "react";
import type { ExportOptions, OutputAccessCheck } from "../domain/exporter/types";
import { checkOutputAccess } from "../services/tauriBridge";

/** Checks that files can be created in the chosen folder, and what is already there. */
export function useOutputFolder(options: ExportOptions, ready: boolean) {
  const { csvLayout, format, outputPath } = options;
  const [checked, setChecked] = useState<{ key: string; access: OutputAccessCheck } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = [outputPath, format, csvLayout].join("|");

  const check = useCallback(async () => {
    const access = await checkOutputAccess({ csvLayout, format, outputPath });
    setChecked({ key, access });
    return access;
  }, [csvLayout, format, key, outputPath]);

  useEffect(() => {
    if (!ready || !outputPath) {
      return undefined;
    }

    let active = true;
    void checkOutputAccess({ csvLayout, format, outputPath }).then(
      (access) => active && setChecked({ key, access }),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [attempt, csvLayout, format, key, outputPath, ready]);

  /** Looks again after something may have changed in the folder. */
  const refresh = useCallback(() => setAttempt((current) => current + 1), []);

  const access = checked?.key === key ? checked.access : null;
  return { access, path: access?.resolvedPath || outputPath, check, refresh };
}

export type OutputFolder = ReturnType<typeof useOutputFolder>;
