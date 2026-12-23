import { describe, expect, it } from "vitest";
import {
  buildDiagnosticCommand,
  buildExporterCommand,
  usesStructuredCsvExport,
  validateExportOptions,
} from "./commandBuilder";
import type { ExportOptions } from "./types";

const baseOptions: ExportOptions = {
  format: "html",
  platform: "macOS",
  outputPath: "~/export output",
  databasePath: "/Users/me/Library/Messages/chat.db",
  encryptedBackup: false,
  attachmentRoot: "",
  copyMethod: "full",
  dateRange: "custom",
  startDate: "2020-01-01",
  endDate: "2020-12-31",
  conversationFilter: "steve@apple.com,5558675309",
  customName: "",
  csvLayout: "spenlioCombined",
  useCallerId: false,
  noLazyImages: true,
  ignoreDiskWarning: false,
  noProgress: true,
};

describe("buildExporterCommand", () => {
  it("builds the supported imessage-exporter arguments", () => {
    const command = buildExporterCommand("imessage-exporter", baseOptions);

    expect(command.args).toEqual([
      "-f",
      "html",
      "-o",
      "~/export output",
      "-c",
      "full",
      "-a",
      "macOS",
      "-p",
      "/Users/me/Library/Messages/chat.db",
      "-s",
      "2020-01-01",
      "-e",
      "2021-01-01",
      "-t",
      "steve@apple.com,5558675309",
      "-l",
      "--no-progress",
    ]);
    expect(command.displayCommand).toContain("\"~/export output\"");
  });

  it("asks the exporter to stop after the last chosen day, not before it", () => {
    const lastDay = (endDate: string) => {
      const { args } = buildExporterCommand("imessage-exporter", { ...baseOptions, endDate });
      return args[args.indexOf("-e") + 1];
    };

    expect(lastDay("2024-02-28")).toBe("2024-02-29");
    expect(lastDay("2026-11-30")).toBe("2026-12-01");
  });

  it("accepts a single day", () => {
    expect(
      validateExportOptions("imessage-exporter", {
        ...baseOptions,
        startDate: "2026-12-23",
        endDate: "2026-12-23",
      }),
    ).toEqual([]);
  });

  it("validates date ranges and conflicting identity options", () => {
    const issues = validateExportOptions("imessage-exporter", {
      ...baseOptions,
      startDate: "2021-01-01",
      endDate: "2020-01-01",
      customName: "Me",
      useCallerId: true,
    });

    expect(issues.map((issue) => issue.field)).toEqual(["endDate", "customName"]);
  });

  it("validates impossible calendar dates", () => {
    const issues = validateExportOptions("imessage-exporter", {
      ...baseOptions,
      startDate: "2024-02-31",
      endDate: "2024-13-01",
    });

    expect(issues).toEqual([
      {
        field: "startDate",
        message: "The first day isn't a real date. Pick it from the calendar.",
      },
      {
        field: "endDate",
        message: "The last day isn't a real date. Pick it from the calendar.",
      },
    ]);
  });

  it("validates platform-specific source paths", () => {
    expect(
      validateExportOptions("imessage-exporter", {
        ...baseOptions,
        platform: "iOS",
        databasePath: "",
      }).map((issue) => issue.message),
    ).toContain("Choose an iPhone backup to continue.");

    expect(
      validateExportOptions("imessage-exporter", {
        ...baseOptions,
        platform: "macOS",
        databasePath: "/Users/me/Messages",
      }).map((issue) => issue.message),
    ).toContain("Choose a file called chat.db, or pick This Mac.");

    expect(
      validateExportOptions("imessage-exporter", {
        ...baseOptions,
        platform: "iOS",
        databasePath: "/Users/me/Library/Messages/chat.db",
      }).map((issue) => issue.message),
    ).toContain("That's a file from a Mac. Choose an iPhone backup instead.");

    expect(
      validateExportOptions("imessage-exporter", {
        ...baseOptions,
        platform: "iOS",
        databasePath: "/Users/me/Library/Application Support/MobileSync/Backup/ABC",
      }),
    ).toEqual([]);
  });

  it("builds advanced identity and safety arguments", () => {
    const command = buildExporterCommand("imessage-exporter", {
      ...baseOptions,
      customName: "Jude",
      ignoreDiskWarning: true,
      noLazyImages: false,
      noProgress: false,
      useCallerId: false,
    });

    expect(command.args).toContain("-m");
    expect(command.args).toContain("Jude");
    expect(command.args).toContain("-b");
    expect(command.args).not.toContain("-i");
    expect(command.args).not.toContain("-l");
    expect(command.args).not.toContain("--no-progress");
  });

  it("uses text exporter output when the user selects CSV conversion", () => {
    const command = buildExporterCommand("imessage-exporter", {
      ...baseOptions,
      format: "csv",
    });

    expect(command.requestedFormat).toBe("csv");
    expect(command.exporterFormat).toBe("txt");
    expect(command.csvLayout).toBe("spenlioCombined");
    expect(command.args.slice(0, 2)).toEqual(["-f", "txt"]);
  });

  it("does not copy photos for a spreadsheet, which only holds text", () => {
    const { args } = buildExporterCommand("imessage-exporter", {
      ...baseOptions,
      format: "csv",
      copyMethod: "full",
    });

    expect(args[args.indexOf("-c") + 1]).toBe("disabled");
  });

  it("normalizes Windows extended path prefixes in command args and previews", () => {
    const command = buildExporterCommand("imessage-exporter", {
      ...baseOptions,
      outputPath: "\\\\?\\D:\\Exports",
      databasePath: "\\\\?\\D:\\Messages\\chat.db",
      attachmentRoot: "\\\\?\\D:\\Messages\\Attachments",
    });

    expect(command.args).toContain("D:\\Exports");
    expect(command.args).toContain("D:\\Messages\\chat.db");
    expect(command.args).toContain("D:\\Messages\\Attachments");
    expect(command.displayCommand).not.toContain("\\\\?\\");
  });

  it("does not require an exporter binary for structured finance CSV layouts", () => {
    const structuredCsvOptions: ExportOptions = {
      ...baseOptions,
      format: "csv",
      platform: "iOS",
      databasePath: "/Users/me/Library/Application Support/MobileSync/Backup/ABC",
      csvLayout: "spenlioCombined",
    };

    expect(usesStructuredCsvExport(structuredCsvOptions)).toBe(true);
    expect(validateExportOptions("", structuredCsvOptions)).toEqual([]);
    expect(
      validateExportOptions("", {
        ...structuredCsvOptions,
        csvLayout: "transcriptLines",
      }),
    ).toContainEqual({
      field: "executablePath",
      message: "The export tool is not set up yet.",
    });
  });

  it("builds iOS backup commands without macOS attachment roots", () => {
    const command = buildExporterCommand("imessage-exporter", {
      ...baseOptions,
      platform: "iOS",
      databasePath: "/Users/me/Library/Application Support/MobileSync/Backup/ABC",
      encryptedBackup: true,
      attachmentRoot: "/Users/me/Library/Messages/Attachments",
    });

    expect(command.args).toContain("iOS");
    expect(command.args).toContain("/Users/me/Library/Application Support/MobileSync/Backup/ABC");
    expect(command.args).not.toContain("-r");
    expect(command.args).not.toContain("--cleartext-password");
  });

  it("requires a current-run password only for encrypted iPhone backups", () => {
    const encryptedOptions: ExportOptions = {
      ...baseOptions,
      platform: "iOS",
      databasePath: "/Users/me/Library/Application Support/MobileSync/Backup/ABC",
      encryptedBackup: true,
    };

    expect(validateExportOptions("imessage-exporter", encryptedOptions)).toContainEqual({
      field: "backupPassword",
      message: "Type the password for this backup first.",
    });
    expect(
      validateExportOptions("imessage-exporter", encryptedOptions, {
        backupPassword: "correct horse battery staple",
      }),
    ).toEqual([]);
    expect(
      validateExportOptions("imessage-exporter", {
        ...encryptedOptions,
        encryptedBackup: false,
      }),
    ).toEqual([]);
  });

  it("builds upstream diagnostic arguments with optional source paths", () => {
    const command = buildDiagnosticCommand("imessage-exporter", {
      ...baseOptions,
      attachmentRoot: "/Users/me/Library/Messages",
    });

    expect(command.args).toEqual([
      "-d",
      "-a",
      "macOS",
      "-p",
      "/Users/me/Library/Messages/chat.db",
      "-r",
      "/Users/me/Library/Messages",
    ]);
  });

  it("keeps iOS diagnostics focused on the backup source", () => {
    const command = buildDiagnosticCommand("imessage-exporter", {
      ...baseOptions,
      platform: "iOS",
      databasePath: "/Users/me/Library/Application Support/MobileSync/Backup/ABC",
      attachmentRoot: "/Users/me/Library/Messages/Attachments",
    });

    expect(command.args).toEqual([
      "-d",
      "-a",
      "iOS",
      "-p",
      "/Users/me/Library/Application Support/MobileSync/Backup/ABC",
    ]);
  });
});
