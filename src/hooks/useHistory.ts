import { useCallback, useEffect, useState } from "react";
import type { StoredLogEntry } from "../domain/exporter/types";
import { listExporterLogs } from "../services/tauriBridge";
import type { Notify } from "./useToasts";

/** Past runs, read again whenever the panel opens so launches stay quick. */
export function useHistory(open: boolean, notify: Notify) {
  const [logs, setLogs] = useState<StoredLogEntry[] | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLogs(await listExporterLogs());
    } catch (error) {
      notify("Your past exports couldn't be listed.", error);
    }
  }, [notify]);

  useEffect(() => {
    if (open) {
      void refresh();
    }
  }, [open, refresh]);

  return { logs, refresh };
}
