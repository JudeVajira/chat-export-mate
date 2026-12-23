import { describe, expect, it } from "vitest";
import { defaultExportOptions } from "./defaults";
import { coerceExportPreferences, createExportPreferences, restoreExportOptions } from "./preferences";
import type { ExportOptions, ExportPreferences } from "./types";

const savedAt = "2026-06-27T09:00:00.000Z";
const save = (changes: Partial<ExportOptions> = {}) =>
  createExportPreferences({ ...defaultExportOptions, ...changes }, savedAt);

/** Reads settings back the way the app does after a restart. */
const reload = (value: unknown) => coerceExportPreferences(JSON.parse(JSON.stringify(value)));

/** The same settings as an older version of the app would have written them. */
function without(preferences: ExportPreferences, ...fields: Array<keyof ExportOptions>) {
  const options: Record<string, unknown> = { ...preferences.options };
  for (const field of fields) {
    delete options[field];
  }
  return { ...preferences, options };
}

describe("export preferences", () => {
  it("fills in empty fields when saving", () => {
    expect(save({ databasePath: undefined, customName: undefined, outputPath: "D:/Exports" })).toEqual({
      schemaVersion: 1,
      savedAt,
      options: { ...defaultExportOptions, databasePath: "", customName: "", outputPath: "D:/Exports" },
    });
  });

  it("restores saved choices over the defaults", () => {
    const changes = { format: "txt", platform: "iOS", copyMethod: "disabled" } as const;

    expect(restoreExportOptions(defaultExportOptions, reload(save(changes)))).toEqual({
      ...defaultExportOptions,
      ...changes,
    });
    expect(restoreExportOptions(defaultExportOptions, null)).toBe(defaultExportOptions);
  });

  it("follows the calendar when a named range was saved", () => {
    const savedInJune = save({
      dateRange: "lastMonth",
      startDate: "2026-05-01",
      endDate: "2026-05-31",
    });

    expect(
      restoreExportOptions(defaultExportOptions, savedInJune, new Date(2027, 0, 5)),
    ).toMatchObject({ dateRange: "lastMonth", startDate: "2026-12-01", endDate: "2026-12-31" });
  });

  it("keeps exact dates exactly as chosen", () => {
    const dates = { dateRange: "custom", startDate: "2026-05-04", endDate: "2026-05-09" } as const;

    expect(
      restoreExportOptions(defaultExportOptions, save(dates), new Date(2027, 0, 5)),
    ).toMatchObject(dates);
  });

  it("reads settings saved before date ranges had names", () => {
    const dated = without(save({ startDate: "2026-05-04" }), "dateRange");
    const undated = without(save(), "dateRange");

    expect(reload(dated)?.options.dateRange).toBe("custom");
    expect(reload(undated)?.options.dateRange).toBe("all");
  });

  it.each(["spenlioCombined", "spenlioBySender", "transcriptLines"] as const)(
    "keeps the %s CSV layout",
    (csvLayout) => {
      expect(reload(save({ format: "csv", csvLayout }))?.options).toMatchObject({
        format: "csv",
        csvLayout,
      });
    },
  );

  it("gives settings from before CSV layouts the combined Spenlio one", () => {
    expect(reload(without(save({ format: "csv" }), "csvLayout"))?.options.csvLayout).toBe(
      "spenlioCombined",
    );
  });

  it("removes Windows path prefixes when saving and restoring", () => {
    const plain = {
      outputPath: "D:\\Exports",
      databasePath: "D:\\Backups\\Device",
      attachmentRoot: "D:\\Attachments",
    };
    const prefixed = {
      outputPath: "\\\\?\\D:\\Exports",
      databasePath: "\\\\?\\D:\\Backups\\Device",
      attachmentRoot: "\\\\?\\D:\\Attachments",
    };

    expect(save(prefixed).options).toMatchObject(plain);
    expect(
      reload({ ...save(), options: { ...save().options, ...prefixed } })?.options,
    ).toMatchObject(plain);
  });

  it("rejects settings it can't trust", () => {
    expect(coerceExportPreferences(null)).toBeNull();
    expect(reload({ ...save(), schemaVersion: 2 })).toBeNull();
    expect(reload({ ...save(), options: { ...save().options, format: "pdf" } })).toBeNull();
  });

  it("never saves the backup password", () => {
    const saved = JSON.stringify(
      save({
        platform: "iOS",
        encryptedBackup: true,
        backupPassword: "never-write-this",
      } as Partial<ExportOptions>),
    );

    expect(saved).toContain('"encryptedBackup":true');
    expect(saved).not.toContain("never-write-this");
    expect(saved).not.toContain("backupPassword");
  });

  it("keeps one signature when an earlier version saved two", () => {
    const saved = createExportPreferences({
      ...defaultExportOptions,
      customName: "Jo",
      useCallerId: true,
    });

    expect(coerceExportPreferences(saved)?.options).toMatchObject({
      customName: "",
      useCallerId: true,
    });
  });
});
