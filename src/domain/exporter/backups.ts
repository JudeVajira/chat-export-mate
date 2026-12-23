import type { IphoneBackupCandidate } from "./types";

/** Where the chosen backup stands. `checking` lasts until the folder has been looked at. */
export type SelectedBackup =
  | { state: "none" | "checking" }
  | { state: "missing"; path: string }
  | { state: "ready"; backup: IphoneBackupCandidate };

export function backupPath(backup: IphoneBackupCandidate): string {
  return backup.resolvedPath ?? backup.path;
}

export function backupName(backup: IphoneBackupCandidate): string {
  return backup.deviceName || backup.displayName;
}

export function selectedBackup(
  path: string,
  chosen: IphoneBackupCandidate | null,
  missingPath: string | null,
): SelectedBackup {
  if (!path) {
    return { state: "none" };
  }
  if (chosen && backupPath(chosen) === path) {
    return { state: "ready", backup: chosen };
  }
  return missingPath === path ? { state: "missing", path } : { state: "checking" };
}
