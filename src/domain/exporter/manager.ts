import type { ExporterProbe, ManagedExporterState } from "./types";

export function getInstallActionLabel(probe: ExporterProbe, updateAvailable: boolean): string {
  if (!probe.found) {
    return "Install now";
  }

  if (!probe.managed) {
    return "Install the app's own copy";
  }

  return updateAvailable ? "Update" : "Reinstall";
}

export function describeProbeSource(probe: ExporterProbe): string {
  if (probe.managed) {
    return "Installed and looked after by this app";
  }

  return probe.source === "custom" ? "A file you chose" : "Found on this computer";
}

export function isCustomExporterProbe(probe: ExporterProbe): boolean {
  return probe.source === "custom";
}

export function getActivatableManagedVersions(state: ManagedExporterState): string[] {
  return state.installedVersions.filter((version) => version !== state.activeVersion);
}
