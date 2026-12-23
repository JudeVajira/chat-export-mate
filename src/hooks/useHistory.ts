import { useCallback, useEffect, useState } from "react";
import type { StoredLogEntry } from "../domain/exporter/types";
import { listExporterLogs } from "../services/tauriBridge";

/** Past runs, read again whenever the panel opens so launches stay quick. */
export function useHistory(open: boolean) {
  const [logs, setLogs] = useState<StoredLogEntry[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLogs(await listExporterLogs());
      setProblem(null);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    if (open) {
      void refresh();
    }
  }, [open, refresh]);

  return { logs, problem };
}
