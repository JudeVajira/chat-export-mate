import { describe, expect, it } from "vitest";
import { toolProblem, translateExporterError } from "./errors";

describe("translateExporterError", () => {
  it.each([
    ["Operation not permitted while opening ~/Library/Messages/chat.db", "retry"],
    ["encrypted backup requires password", "password"],
    ["Unable to unlock the backup keybag", "password"],
    ["Manifest.db: no such file or directory", "source"],
    ["Not enough free disk space", "space"],
    // Word for word from the backend and from imessage-exporter.
    ["No named business-sender SMS messages were found. Phone-number conversations", "range"],
    ["No text transcript files were found in the export folder.", "range"],
    ['Specified export path C:/out contains existing "html" export data!', "retry"],
    ["export.csv is open in another program, so it could not be replaced: (os error 32)", "retry"],
    ["Invalid configuration: File not found in backup: 31bb", "source"],
    ["Failed to convert image: imagemagick", "photos"],
    ["Failed writing decrypted Manifest.db: There is not enough space on the disk. (os error 112)", "space"],
    ["Selected filter `zzz` does not match any participants!", "person"],
    ["Password or derived key is incorrect", "password"],
    ["Manifest.plist not found at C:/Backup/1", "source"],
    ["Manifest.db not found or could not be decrypted", "source"],
    ["Invalid configuration: Database file `C:/B/31/31bb` does not exist at the specified path!", "source"],
    ["Invalid configuration: Supplied --attachment-root `/Volumes/Old` does not exist!", "attachments"],
  ])("sends %j to the step that can fix it", (details, recovery) => {
    expect(translateExporterError(details)).toMatchObject({ recovery, rawDetails: details });
  });

  it("isn't misled by warnings every Windows run prints", () => {
    const error = translateExporterError(
      [
        "No HEIC converter found, image attachments will not be converted!",
        "Unable to build contacts index: Database file `C:/Backup/1/31/31bb` does not exist at the specified path!",
        "Continuing without contact names...",
        "Building cache...",
        "  [1/5] Caching chats...",
        "Something brand new broke",
      ].join("\r\n"),
    );

    expect(error.title).toBe("The export stopped early");
    expect(error.rawDetails).toBe("Something brand new broke");
  });

  it("doesn't blame a warning when the tool was stopped without a word", () => {
    const only = "No HEIC converter found, image attachments will not be converted!";

    expect(translateExporterError(only)).toMatchObject({
      title: "The export stopped early",
      rawDetails: only,
    });
  });

  it("doesn't call it a wrong password when nobody was asked for one", () => {
    for (const details of [
      "Encrypted backups need the backup password. The password is used only for this export and is not saved.",
      "No terminal available to prompt for the iOS backup password",
    ]) {
      expect(translateExporterError(details)).toMatchObject({
        title: "This backup has a password",
        recovery: "password",
      });
    }
  });

  it("isn't misled by an encrypted backup that opened with its password", () => {
    const error = translateExporterError(
      [
        "Decrypting iOS backup...",
        "  [1/5] Deriving backup keys...",
        "  [2/5] Resolving messages database...",
        "  [3/5] Decrypting messages database...",
        "  [5/5] Decrypting contacts database...",
        "Decrypted iOS backup: Sam's iPhone (version 26.1)",
        "Not enough free disk space",
      ].join("\n"),
    );

    expect(error.recovery).toBe("space");
    expect(error.rawDetails).toBe("Not enough free disk space");
  });

  it("explains what ended the run, not the photos it skipped along the way", () => {
    const skipped = [
      "Unable to copy C:/a.heic to C:/b.heic: Access is denied. (os error 5)",
      "Unable to convert C:/c.heic",
    ];

    expect(
      translateExporterError([...skipped, "Unable to export: No space left on device (os error 28)"].join("\n"))
        .recovery,
    ).toBe("space");
    expect(
      translateExporterError([...skipped, "Unable to export: something new"].join("\n")).title,
    ).toBe("The export stopped early");
  });

  it("doesn't blame the backup when the tool itself is gone", () => {
    const gone =
      "Could not start the export tool: The system cannot find the file specified. (os error 2)";

    expect(translateExporterError(gone).title).toBe("This computer blocked the export tool");
  });

  it("tells a spreadsheet that is still open apart from a blocked folder", () => {
    const busy = "The process cannot access the file because it is being used by another process. (os error 32)";

    expect(translateExporterError(busy).steps[0]).toContain("Close the spreadsheet");
    expect(translateExporterError("Access is denied. (os error 5)").title).toContain("wasn't allowed");
  });

  it("tells being offline, being blocked and having no tool apart", () => {
    expect(toolProblem(new Error("offline"), true)).toMatchObject({ recovery: "retry" });
    expect(
      toolProblem("Downloaded imessage-exporter 4.2.0 could not be verified: Access is denied.", true).title,
    ).toBe("This computer blocked the export tool");
    expect(toolProblem("There is not enough space on the disk. (os error 112)", true).title).toContain(
      "drive is full",
    );
    expect(toolProblem("Access is denied. (os error 5)", true).title).toBe(
      "This computer blocked the export tool",
    );
    expect(toolProblem("no asset", false)).toMatchObject({ recovery: "tool", rawDetails: "no asset" });
  });

  it("tells Mac users about Full Disk Access", () => {
    const { macSteps, steps } = translateExporterError("Operation not permitted (os error 1)");

    expect(macSteps?.join(" ")).toContain("Full Disk Access");
    expect(steps.join(" ")).not.toContain("Full Disk Access");
  });

  it("explains that the backup password can differ from the passcode", () => {
    expect(translateExporterError("wrong password").explanation).toContain("passcode");
  });

  it("keeps the original words when it doesn't recognise the problem", () => {
    const error = translateExporterError("  totally new upstream failure\n");

    expect(error.title).toBe("The export stopped early");
    expect(error.recovery).toBe("retry");
    expect(error.rawDetails).toBe("totally new upstream failure");
  });

  it("leaves out details when there are none", () => {
    expect(translateExporterError("").rawDetails).toBeUndefined();
  });
});
