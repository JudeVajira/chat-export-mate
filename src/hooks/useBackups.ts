import { useCallback, useEffect, useRef, useState } from "react";
import { backupPath, selectedBackup } from "../domain/exporter/backups";
import type { ExportOptions, IphoneBackupCandidate } from "../domain/exporter/types";
import {
  describeIphoneBackup,
  isDesktop,
  listIphoneBackups,
  selectBackupFolder,
} from "../services/tauriBridge";
import type { OptionChanges } from "./useExportOptions";
import type { Notify } from "./useToasts";

/** Finds iPhone backups on this computer and keeps track of the chosen one. */
export function useBackups({
  options,
  update,
  ready,
  notify,
}: {
  options: ExportOptions;
  update: (changes: OptionChanges) => void;
  ready: boolean;
  notify: Notify;
}) {
  const [found, setFound] = useState<IphoneBackupCandidate[]>([]);
  const [chosen, setChosen] = useState<IphoneBackupCandidate | null>(null);
  const [missingPath, setMissingPath] = useState<string | null>(null);
  const [scanning, setScanning] = useState(true);
  const [folderProblem, setFolderProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [searches, setSearches] = useState(0);
  const scan = useRef<Promise<void> | null>(null);
  const path = options.platform === "iOS" ? (options.databasePath ?? "") : "";

  const choose = useCallback(
    (backup: IphoneBackupCandidate) => {
      setFolderProblem(null);
      setMissingPath(null);
      setChosen(backup);
      update({
        platform: "iOS",
        databasePath: backupPath(backup),
        attachmentRoot: "",
        encryptedBackup: backup.encrypted ?? false,
      });
    },
    [update],
  );

  /** `quietly` keeps the page as it is, for a search that nobody asked for. */
  const refresh = useCallback((quietly = false) => {
    setAttempt((current) => current + 1);
    if (!quietly) {
      setScanning(true);
    }
    scan.current ??= (async () => {
      try {
        setFound(await listIphoneBackups());
      } catch (error) {
        notify("The search for iPhone backups didn't work. You can still choose the folder yourself.", error);
      } finally {
        scan.current = null;
        setScanning(false);
      }
    })();
    return scan.current;
  }, [notify]);

  const lookAgain = useCallback(() => {
    setSearches((current) => current + 1);
    return refresh();
  }, [refresh]);

  useEffect(() => {
    if (ready) {
      void refresh();
    }
  }, [ready, refresh]);

  // Look at the chosen folder itself on every search. Since last time it may have been moved,
  // deleted or given a password, or sit on a drive that has just been plugged back in.
  useEffect(() => {
    if (!ready || !path) {
      return undefined;
    }

    let active = true;
    void (isDesktop ? describeIphoneBackup(path) : Promise.resolve(null))
      .catch(() => null)
      .then((backup) => {
        if (!active) {
          return;
        }
        setChosen(backup);
        setMissingPath(backup ? null : path);
        if (backup) {
          // The folder can answer to another name than the saved one, such as through a shortcut.
          // Another backup may have been picked while this one was read.
          update((current) =>
            current.databasePath === path
              ? {
                  databasePath: backupPath(backup),
                  ...(backup.encrypted == null ? {} : { encryptedBackup: backup.encrypted }),
                }
              : {},
          );
        }
      });
    return () => {
      active = false;
    };
  }, [attempt, path, ready, update]);

  // Start with the newest backup when nothing has been chosen yet.
  useEffect(() => {
    if (ready && options.platform === "iOS" && !path && found.length > 0) {
      choose(found[0]);
    }
  }, [choose, found, options.platform, path, ready]);

  const chooseFolder = useCallback(async () => {
    setFolderProblem(null);
    try {
      const folder = await selectBackupFolder();
      if (!folder) {
        return;
      }

      const backup = await describeIphoneBackup(folder);
      if (backup) {
        choose(backup);
      } else {
        setFolderProblem(
          "That folder isn't an iPhone backup. Look inside the folder called Backup, and pick the one whose name is a long mix of letters and numbers.",
        );
      }
    } catch (error) {
      notify("That folder couldn't be opened.", error);
    }
  }, [choose, notify]);

  const listed =
    chosen && !found.some((backup) => backupPath(backup) === backupPath(chosen))
      ? [chosen, ...found]
      : found;

  return {
    backups: listed,
    selected: selectedBackup(path, chosen, missingPath),
    scanning,
    /** How often someone pressed Look again. */
    searches,
    folderProblem,
    choose,
    chooseFolder,
    lookAgain,
    refresh,
  };
}

export type Backups = ReturnType<typeof useBackups>;
