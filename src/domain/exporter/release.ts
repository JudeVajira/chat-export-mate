import type { SystemSnapshot } from "./types";

/** The systems upstream publishes a ready-made exporter for. */
const downloadableTargets = new Set(["windows-x64", "macos-x64", "macos-arm64"]);

export function canDownloadExporter(snapshot: Pick<SystemSnapshot, "os" | "arch">): boolean {
  return downloadableTargets.has(`${normalizeOs(snapshot.os)}-${normalizeArch(snapshot.arch)}`);
}

export function isUpdateAvailable(
  installedVersion: string | null | undefined,
  latestVersion: string | null | undefined,
): boolean {
  return Boolean(
    installedVersion && latestVersion && compareVersions(installedVersion, latestVersion) < 0,
  );
}

export function compareVersions(left: string, right: string): number {
  const leftParts = versionParts(left);
  const rightParts = versionParts(right);
  const length = Math.max(leftParts.length, rightParts.length);

  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) {
      return Math.sign(difference);
    }
  }

  return 0;
}

function versionParts(version: string): number[] {
  return version.trim().replace(/^v/u, "").split(".").map(Number);
}

function normalizeOs(os: string): string {
  const name = os.toLowerCase();
  if (name.includes("darwin") || name.includes("macos")) {
    return "macos";
  }
  return name.includes("windows") || name === "win32" ? "windows" : name;
}

function normalizeArch(arch: string): string {
  const name = arch.toLowerCase();
  if (name === "x86_64" || name === "amd64") {
    return "x64";
  }
  return name === "aarch64" ? "arm64" : name;
}
