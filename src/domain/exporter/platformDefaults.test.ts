import { describe, expect, it } from "vitest";
import type { ExportOptions } from "./types";
import {
  alignSourcePlatformToHost,
  defaultSourcePlatformForHost,
  fileManagerName,
} from "./platformDefaults";

const baseOptions: ExportOptions = {
  format: "html",
  platform: "macOS",
  outputPath: "~/My messages",
  databasePath: "",
  encryptedBackup: false,
  attachmentRoot: "/Users/me/Library/Messages/Attachments",
  copyMethod: "full",
  dateRange: "all",
  startDate: "",
  endDate: "",
  conversationFilter: "",
  customName: "",
  csvLayout: "spenlioCombined",
  useCallerId: false,
  noLazyImages: false,
  ignoreDiskWarning: false,
  noProgress: true,
};

describe("platformDefaults", () => {
  it("defaults Windows hosts to iPhone backup sources", () => {
    expect(defaultSourcePlatformForHost({ os: "windows" })).toBe("iOS");
  });

  it("keeps Mac hosts on Mac Messages sources", () => {
    expect(defaultSourcePlatformForHost({ os: "macos" })).toBe("macOS");
    expect(defaultSourcePlatformForHost({ os: "darwin" })).toBe("macOS");
  });

  it("names the file manager people know", () => {
    expect(fileManagerName({ os: "windows" })).toBe("Explorer");
    expect(fileManagerName({ os: "macos" })).toBe("Finder");
    expect(fileManagerName(null)).toBe("the file manager");
  });

  it("aligns an empty Windows source to iPhone backup and clears Mac-only attachment roots", () => {
    expect(alignSourcePlatformToHost(baseOptions, { os: "windows" })).toMatchObject({
      platform: "iOS",
      attachmentRoot: "",
    });
  });

  it("does not rewrite a user-selected source path", () => {
    const selected = {
      ...baseOptions,
      databasePath: "C:/Users/me/AppData/Roaming/Apple Computer/MobileSync/Backup/device",
    };

    expect(alignSourcePlatformToHost(selected, { os: "windows" })).toBe(selected);
  });
});
