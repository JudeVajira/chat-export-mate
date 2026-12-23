import { describe, expect, it } from "vitest";
import { canDownloadExporter, compareVersions, isUpdateAvailable } from "./release";

describe("exporter releases", () => {
  it("knows which computers have a ready-made exporter", () => {
    expect(canDownloadExporter({ os: "windows", arch: "x86_64" })).toBe(true);
    expect(canDownloadExporter({ os: "darwin", arch: "aarch64" })).toBe(true);
    expect(canDownloadExporter({ os: "macos", arch: "x86_64" })).toBe(true);
    expect(canDownloadExporter({ os: "windows", arch: "aarch64" })).toBe(false);
    expect(canDownloadExporter({ os: "linux", arch: "x86_64" })).toBe(false);
  });

  it("compares versions by number, with or without a v", () => {
    expect(compareVersions("v4.1.9", "4.2.0")).toBe(-1);
    expect(compareVersions("4.10.0", "4.9.0")).toBe(1);
    expect(compareVersions("4.2", "4.2.0")).toBe(0);
  });

  it("offers an update only when a newer version is known", () => {
    expect(isUpdateAvailable("4.1.0", "4.2.0")).toBe(true);
    expect(isUpdateAvailable("4.2.0", "4.2.0")).toBe(false);
    expect(isUpdateAvailable(null, "4.2.0")).toBe(false);
    expect(isUpdateAvailable("4.1.0", undefined)).toBe(false);
  });
});
