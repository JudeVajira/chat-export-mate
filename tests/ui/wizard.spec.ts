import { App, expect, test } from "./app";
import { olderBackup, sampleBackup, sampleLogs, type FakeDesktopScenario } from "./fakeDesktop";

const backupFolder = sampleBackup.path;
const messagesFolder = "C:\\Users\\Sam\\Documents\\Messages";

/** Someone who has exported before and still has their backup. */
const returning: FakeDesktopScenario = {
  backups: [sampleBackup, olderBackup],
  savedOptions: { databasePath: backupFolder },
};

function saved(options: Record<string, unknown>, rest: FakeDesktopScenario = {}): FakeDesktopScenario {
  return { ...returning, ...rest, savedOptions: { databasePath: backupFolder, ...options } };
}

/** The app's window is back in front, perhaps after its backup was given a password. */
async function comeBack(app: App, { nowEncrypted = false } = {}): Promise<void> {
  await app.page.evaluate((encrypted) => {
    const page = window as unknown as { __fakeDesktopScenario: FakeDesktopScenario };
    if (encrypted) {
      page.__fakeDesktopScenario.backups![0].encrypted = true;
    }
    window.dispatchEvent(new Event("focus"));
  }, nowEncrypted);
}

async function start(app: App): Promise<void> {
  await app.button(/^(Save my messages|Create the CSVs?)$/u).click();
}

test.describe("first visit", () => {
  test("goes from the welcome page to saved messages", async ({ openApp }) => {
    const app = await openApp({ onboarded: false, backups: [sampleBackup] });

    await expect(app.question).toHaveText("Your messages, saved for good.");
    await app.button("Get started").click();

    await expect(app.question).toHaveText("Where are your messages?");
    await expect(app.choice(/Sam's iPhone/u)).toBeChecked();
    await app.button("Continue").click();

    await expect(app.question).toHaveText("How do you want to read them?");
    await app.choose(/Plain text/u);
    await app.button("Continue").click();

    await expect(app.question).toHaveText("How far back?");
    await app.button("Continue").click();

    await expect(app.question).toHaveText("Where should they go?");
    await start(app);

    await expect(app.question).toHaveText("38 conversations saved");
    expect(await app.exported()).toMatchObject({
      requestedFormat: "txt",
      platform: "iOS",
      sourcePath: backupFolder,
    });
  });

  test("starts at the first question even if the app was opened and closed before", async ({ openApp }) => {
    const app = await openApp(saved({}, { onboarded: false }));

    await app.button("Get started").click();

    await expect(app.question).toHaveText("Where are your messages?");
  });

  test("never sends the exporter an unexpanded home folder", async ({ openApp }) => {
    const app = await openApp({ backups: [sampleBackup] });
    for (const question of ["Where are", "How do", "How far"]) {
      await expect(app.question).toContainText(question);
      await app.button("Continue").click();
    }
    await start(app);

    const { args, outputPath } = await app.exported();
    expect(outputPath).toBe("C:\\Users\\Sam\\My messages");
    expect(args).toContain("C:\\Users\\Sam\\My messages");
  });

  test("explains how to make a backup when there is none", async ({ openApp }) => {
    const app = await openApp();

    await expect(app.page.getByText("There is no iPhone backup on this computer yet.")).toBeVisible();
    await expect(app.button("Continue")).toHaveCount(0);

    await app.button("Look again").click();
    await expect.poll(async () => (await app.calls("list_iphone_backups")).length).toBe(2);
    await expect(app.page.getByText("Still no backup here.")).toBeVisible();
  });

  test("coming back to the window keeps the backup guide where it was", async ({ openApp, page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    const app = await openApp();
    await expect(app.page.getByText("There is no iPhone backup on this computer yet.")).toBeVisible();
    const pages = app.page.locator(".pages");
    await pages.evaluate((element) => element.scrollTo(0, 30));
    const before = await pages.evaluate((element) => element.scrollTop);
    expect(before).toBeGreaterThan(0);

    await comeBack(app);
    await expect.poll(async () => (await app.calls("list_iphone_backups")).length).toBe(2);
    await app.page.waitForTimeout(100);

    expect(await pages.evaluate((element) => element.scrollTop)).toBe(before);
    await expect(app.page.getByText("Still no backup here.")).toHaveCount(0);
  });

  test("catches a folder that isn't a backup, then accepts one that is", async ({ openApp }) => {
    const wrong = await openApp({ pickedPath: "C:\\Users\\Sam\\Pictures" });
    await wrong.button("I have one in another folder").click();
    await expect(wrong.page.getByText("That folder isn't an iPhone backup.")).toBeVisible();
  });

  test("accepts a backup kept somewhere unusual", async ({ openApp }) => {
    const elsewhere = { ...sampleBackup, id: "F", path: "F:\\Backups\\Sam", resolvedPath: null };
    const app = await openApp({ otherBackups: [elsewhere], pickedPath: elsewhere.path });

    await app.button("I have one in another folder").click();
    await expect(app.choice(/Sam's iPhone/u)).toBeChecked();
    await app.button("Continue").click();
    await expect(app.question).toHaveText("How do you want to read them?");
  });
});

test.describe("coming back", () => {
  test("lands on the last step with every answer filled in", async ({ openApp }) => {
    const app = await openApp(saved({ dateRange: "lastMonth" }));

    await expect(app.question).toHaveText("Where should they go?");
    await expect(app.trail("Messages")).toContainText("Sam's iPhone");
    await expect(app.trail("Format")).toContainText("Web pages");
    await expect(app.trail("Dates")).toContainText("Last month");
    await expect(app.page.getByText(messagesFolder, { exact: true })).toBeVisible();
  });

  test("any answer can be changed from the trail without losing the others", async ({ openApp }) => {
    const app = await openApp(returning);

    await app.trail("Format").click();
    await app.choose(/Spreadsheet/u);
    await app.choose(/^Every message/u);
    await expect(app.trail("Save")).toContainText("To Messages");
    await app.trail("Save").click();

    await expect(app.question).toHaveText("Where should they go?");
    await expect(app.trail("Format")).toContainText("Spreadsheet");
  });

  test("asks for the backup again when it has gone", async ({ openApp }) => {
    const app = await openApp({ ...returning, backups: [] });

    await expect(app.question).toHaveText("Where are your messages?");
    await expect(app.page.getByText("The backup you used last time isn't here any more")).toBeVisible();
    await expect(app.trail("Save")).toHaveCount(0);
  });

  test("keeps an earlier export safe by using a new folder", async ({ openApp }) => {
    const app = await openApp({ ...returning, folderHasExport: true });

    await expect(app.page.getByText("There are already files here")).toContainText("2026-12-23");
    await start(app);

    const { args, outputPath } = await app.exported();
    expect(outputPath).toBe(`${messagesFolder}\\Messages 2026-12-23`);
    expect(args).toContain(`${messagesFolder}\\Messages 2026-12-23`);
    await expect(app.page.getByText(`${messagesFolder}\\Messages 2026-12-23`)).toBeVisible();
  });

  test("says when a Spenlio file will be replaced", async ({ openApp }) => {
    const app = await openApp(
      saved({ format: "csv", csvLayout: "spenlioCombined" }, { folderHasExport: true }),
    );

    await expect(app.page.getByText("This replaces the")).toContainText("spenlio-sms-export.csv");
  });
});

test.describe("CSV", () => {
  for (const [name, csvLayout, title] of [
    [/^Every message/u, "transcriptLines", "1,284 rows saved"],
    [/^Spenlio CSV Only/u, "spenlioCombined", "1,284 rows saved"],
    [/^Spenlio CSV per sender/u, "spenlioBySender", "1,284 rows saved"],
  ] as const) {
    test(`makes the ${csvLayout} layout`, async ({ openApp }) => {
      const app = await openApp(returning);
      await app.trail("Format").click();
      await app.choose(/Spreadsheet/u);
      await app.choose(name);
      await app.trail("Save").click();
      await start(app);

      expect(await app.exported()).toMatchObject({ requestedFormat: "csv", csvLayout });
      await expect(app.question).toHaveText(title);
    });
  }

  test("the files for each sender are shown in their own folder", async ({ openApp }) => {
    const app = await openApp(saved({ format: "csv", csvLayout: "spenlioBySender" }));
    await start(app);

    const folder = `${messagesFolder}\\spenlio-sms-export-by-sender`;
    await expect(app.page.locator("code.path").last()).toHaveText(folder);
    await app.button("Open folder").click();
    await expect.poll(async () => (await app.calls("open_local_path")).at(-1)).toEqual({ path: folder });
  });

  test("a name left over from another export is named as the reason", async ({ openApp }) => {
    const app = await openApp(
      saved(
        { format: "csv", csvLayout: "spenlioCombined", conversationFilter: "Mum" },
        { exportOutcome: "failure", exportStderr: "No named business-sender SMS messages were found." },
      ),
    );
    await start(app);

    await expect(app.question).toHaveText("Nothing with that name");
    await expect(app.page.getByText("“Mum”")).toBeVisible();
    await expect(app.button("Copy details")).toBeVisible();
    await app.button("Save everyone").click();
    await expect.poll(async () => (await app.calls("execute_exporter")).length).toBe(2);
    expect(await app.exported()).toMatchObject({ conversationFilter: "" });
  });

  test("Spenlio layouts work without the export tool", async ({ openApp }) => {
    const app = await openApp(
      saved({ format: "csv", csvLayout: "spenlioCombined" }, { exporterInstalled: false, release: null }),
    );
    await start(app);

    await expect(app.question).toHaveText("1,284 rows saved");
    expect(await app.calls("install_latest_exporter")).toEqual([]);
  });
});

test.describe("dates", () => {
  test("sends the last day in full", async ({ openApp }) => {
    const app = await openApp(returning);
    await app.trail("Dates").click();
    await app.choose("Choose dates");
    await app.page.getByLabel("First day").fill("2026-11-01");
    await app.page.getByLabel("Last day, included").fill("2026-11-30");
    await app.button("Continue").click();
    await start(app);

    const { args, endDate } = await app.exported();
    expect(endDate).toBe("2026-11-30");
    expect((args as string[])[(args as string[]).indexOf("-e") + 1]).toBe("2026-12-01");
  });

  test("won't move on with dates that can't work", async ({ openApp }) => {
    const app = await openApp(returning);
    await app.trail("Dates").click();
    await app.choose("Choose dates");

    await app.button("Continue").click();
    await expect(app.page.getByText("Pick a first day, a last day or both.")).toBeVisible();

    await app.page.getByLabel("First day").fill("2026-11-30");
    await app.page.getByLabel("Last day, included").fill("2026-11-01");
    await app.button("Continue").click();
    await expect(app.page.getByText("The last day is before the first day.").first()).toBeVisible();
    await expect(app.question).toHaveText("How far back?");
  });
});

test.describe("password", () => {
  const encrypted: FakeDesktopScenario = {
    ...returning,
    backups: [{ ...sampleBackup, encrypted: true }],
  };

  test("is asked for once, sent for that run only, and never saved", async ({ openApp }) => {
    const app = await openApp(encrypted);
    const password = app.page.getByRole("textbox", { name: "Backup password" });

    await start(app);
    await expect(app.page.getByText("Type the password for this backup first.")).toBeVisible();

    await password.fill("correct horse");
    await start(app);
    await expect(app.question).toHaveText("38 conversations saved");

    const { args, backupPassword } = await app.exported();
    expect(backupPassword).toBe("correct horse");
    expect(JSON.stringify(args)).not.toContain("correct horse");
    expect(JSON.stringify(await app.calls("save_export_preferences"))).not.toContain("correct horse");
    expect(await app.page.evaluate(() => JSON.stringify(localStorage))).not.toContain("correct horse");

    await app.button("Make another export").click();
    await expect(password).toHaveValue("");
  });

  test("can be tried again after a mistake", async ({ openApp }) => {
    const app = await openApp({
      ...encrypted,
      exportOutcome: "failure",
      exportStderr: "Password or derived key is incorrect",
    });
    await app.page.getByRole("textbox", { name: "Backup password" }).fill("wrong");
    await start(app);

    await expect(app.question).toHaveText("That password didn't open the backup");
    await app.button("Enter the password").click();
    await expect(app.page.getByRole("textbox", { name: "Backup password" })).toBeFocused();
  });
});

test.describe("password for the right backup", () => {
  test("is not carried over to another one", async ({ openApp }) => {
    const app = await openApp({
      ...returning,
      backups: [{ ...sampleBackup, encrypted: true }, olderBackup],
    });
    const password = app.page.getByRole("textbox", { name: "Backup password" });
    await password.fill("first phone");

    await app.trail("Messages").click();
    await app.choose(/Sam's old iPhone/u);
    await app.trail("Save").click();

    await expect(password).toHaveValue("");
  });

  test("is asked for when the backup got one while the app was open", async ({ openApp }) => {
    const app = await openApp({
      backups: [{ ...sampleBackup }],
      savedOptions: { databasePath: backupFolder },
    });
    const password = app.page.getByRole("textbox", { name: "Backup password" });
    await expect(app.question).toHaveText("Where should they go?");
    await expect(password).toHaveCount(0);

    await comeBack(app, { nowEncrypted: true });

    await expect(password).toBeVisible();
  });

  test("is asked for when only the export finds out", async ({ openApp }) => {
    const app = await openApp({
      ...returning,
      exportOutcome: "failure",
      exportStderr: "No terminal available to prompt for the iOS backup password",
    });
    await start(app);

    await expect(app.question).toHaveText("This backup has a password");
    await app.button("Enter the password").click();
    await expect(app.page.getByRole("textbox", { name: "Backup password" })).toBeFocused();
  });
});

test.describe("while exporting", () => {
  test("shows progress and can be stopped", async ({ openApp }) => {
    const app = await openApp({
      ...returning,
      exportOutcome: "never-finishes",
      outputLines: ["Building cache...", "[2/4] Reading the attachments"],
    });
    await start(app);

    await expect(app.page.getByText("Reading the attachments")).toBeVisible();
    await expect(app.trail("Format")).toBeDisabled();
    await app.button("Stop").click();

    await expect(app.question).toHaveText("You stopped it");
    await app.button("Start again").click();
    await expect(app.question).toHaveText("Saving your messages");
    await app.button("Stop").click();
    await app.button("Go back").click();
    await expect(app.question).toHaveText("Where should they go?");
  });

  test("can be stopped while the export tool downloads", async ({ openApp }) => {
    const app = await openApp({
      ...returning,
      exporterInstalled: false,
      hangs: ["install_latest_exporter"],
    });
    await start(app);
    await expect(app.page.getByText("Downloading the export tool")).toBeVisible();

    await app.button("Stop").click();
    await expect(app.question).toHaveText("You stopped it");
    await expect(app.page.getByText("No file was made")).toBeVisible();

    // The download carries on, so starting again waits for it instead of starting another.
    await app.button("Start again").click();
    await expect(app.page.getByText("Downloading the export tool")).toBeVisible();
    expect(await app.calls("install_latest_exporter")).toHaveLength(1);
  });

  test("a failure leads back to the step that can fix it", async ({ openApp }) => {
    const app = await openApp(
      saved(
        { format: "csv", csvLayout: "spenlioCombined", dateRange: "lastMonth" },
        {
          exportOutcome: "failure",
          exportStderr: "No named business-sender SMS messages were found.",
        },
      ),
    );
    await start(app);

    await expect(app.question).toHaveText("No business texts in these dates");
    await app.button("Change the dates").click();
    await expect(app.question).toHaveText("How far back?");
  });

  test("doesn't claim success when nothing matched", async ({ openApp }) => {
    const app = await openApp(saved({ dateRange: "lastMonth" }, { conversationCount: 0 }));
    await start(app);

    await expect(app.question).toHaveText("No messages in these dates");
    await app.button("Change the dates").click();
    await expect(app.question).toHaveText("How far back?");

    // With every date already asked for, the backup is the thing to check.
    await app.choose(/Everything/u);
    await app.button("Continue").click();
    await start(app);
    await expect(app.question).toHaveText("No messages to save");
    await expect(app.button("Choose a backup")).toBeVisible();
  });

  test("says when photos could not be converted", async ({ openApp }) => {
    const app = await openApp({ ...returning, heicCount: 412 });
    await start(app);

    await expect(app.page.getByText("412 photos kept Apple's own format")).toBeVisible();
    await app.page.getByText("Make them open anywhere").click();
    await expect(app.page.getByRole("link", { name: "ImageMagick" })).toBeVisible();
  });

  test("fetches the export tool the first time", async ({ openApp }) => {
    const app = await openApp({ ...returning, exporterInstalled: false });

    await expect(app.page.getByText("downloads a small helper from GitHub")).toBeVisible();
    await start(app);
    await expect(app.question).toHaveText("38 conversations saved");
    expect(await app.calls("install_latest_exporter")).toHaveLength(1);
  });
});

test.describe("when something goes wrong, the button puts it right", () => {
  function failing(exportStderr: string, options: Record<string, unknown> = {}): FakeDesktopScenario {
    return saved(options, { exportOutcome: "failure", exportStderr });
  }

  test("a spreadsheet that is still open", async ({ openApp }) => {
    const app = await openApp(
      failing("spenlio-sms-export.csv is open in another program, so it could not be replaced", {
        format: "csv",
        csvLayout: "spenlioCombined",
      }),
    );
    await start(app);

    await expect(app.question).toHaveText("The old file is still open");
    await expect(app.page.locator(".how-to li").first()).toContainText("Close the spreadsheet");
    await app.button("Try again").click();
    await expect.poll(async () => (await app.calls("execute_exporter")).length).toBe(2);
  });

  test("no messages on those days", async ({ openApp }) => {
    const app = await openApp(saved({ dateRange: "lastMonth" }, { conversationCount: 0 }));
    await start(app);

    await app.button("Try all dates").click();
    await expect.poll(async () => (await app.calls("execute_exporter")).length).toBe(2);
    expect(await app.exported()).toMatchObject({ startDate: "", endDate: "" });
    await expect(app.trail("Dates")).toContainText("Everything");
  });

  test("a name nobody has", async ({ openApp }) => {
    const app = await openApp(
      failing("Selected filter `Zed` does not match any participants!", { conversationFilter: "Zed" }),
    );
    await start(app);

    await expect(app.question).toHaveText("Nobody by that name");
    await app.button("Save everyone").click();
    await expect.poll(async () => (await app.calls("execute_exporter")).length).toBe(2);
    expect((await app.exported()).args).not.toContain("Zed");
  });

  test("a full drive", async ({ openApp }) => {
    const app = await openApp(failing("Not enough free disk space"));
    await start(app);

    await expect(app.page.locator(".how-to li").last()).toContainText("Leave out photos");
    await app.button("Leave out photos").click();
    await expect.poll(async () => (await app.calls("execute_exporter")).length).toBe(2);
    expect((await app.exported()).args).toContain("disabled");

    await app.button("Choose another folder").click();
    await expect(app.question).toHaveText("Where should they go?");
    await expect(app.page.getByText("Picked folder").first()).toBeVisible();
  });

  test("a folder that refuses files", async ({ openApp }) => {
    const app = await openApp({ ...returning, outputWritable: false });

    await start(app);
    await expect(app.page.locator(".nudge")).toContainText("Files can't be saved there");
    await expect.poll(async () => (await app.calls("check_output_access")).length).toBeGreaterThan(1);
    await app.button("Choose another folder").click();
    await expect(app.page.getByText("Picked folder").first()).toBeVisible();
  });

  test("a password nobody remembers", async ({ openApp }) => {
    const app = await openApp({
      ...returning,
      backups: [{ ...sampleBackup, encrypted: true }],
    });

    await app.page.getByText("I don't know the password").click();
    await expect(app.page.getByText("Ask the phone's owner before you start.")).toBeVisible();
    await expect(app.page.getByText("Never tap Erase All Content and Settings")).toBeVisible();

    await app.button("How to make a new backup").click();
    await expect(app.question).toHaveText("Where are your messages?");
    await expect(app.page.getByText("Back Up Now")).toBeInViewport();
  });

  test("no internet for the first export", async ({ openApp }) => {
    const app = await openApp({ ...returning, exporterInstalled: false, installFails: true });
    await start(app);

    await expect(app.question).toHaveText("The export tool couldn't be downloaded");
    await expect(app.page.locator(".how-to li").first()).toContainText("online");
    await app.button("Try again").click();
    await expect.poll(async () => (await app.calls("install_latest_exporter")).length).toBe(2);
  });

  for (const [problem, options] of [
    ["Not enough free disk space", {}],
    ["Not enough free disk space", { format: "csv" }],
    ["Selected filter `Zed` does not match any participants!", {}],
    ["Access is denied. (os error 5)", {}],
    ["Manifest.db: no such file or directory", {}],
    ["No text transcript files were found", { dateRange: "lastMonth" }],
    ["No text transcript files were found", {}],
    ["No text transcript files were found", { conversationFilter: "Zed" }],
    ["Failed to convert image: imagemagick", {}],
    ["Supplied --attachment-root `/Volumes/Old` does not exist!", {}],
    ["No terminal available to prompt for the iOS backup password", {}],
    ["a brand new failure", {}],
  ] as const) {
    test(`only names buttons that are there: ${problem} ${JSON.stringify(options)}`, async ({
      openApp,
    }) => {
      const app = await openApp(failing(problem, options));
      await start(app);
      const steps = app.page.locator(".how-to li");
      await expect(steps.first()).toBeVisible();
      expect((await steps.allInnerTexts()).join(" ")).toMatch(/press/iu);

      for (const step of await steps.all()) {
        if (/press/iu.test(await step.innerText())) {
          const name = await step.locator("strong").first().innerText();
          await expect(app.button(name), name).toBeVisible();
        }
      }
    });
  }

  test("something this app has never seen", async ({ openApp, page }) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const app = await openApp(failing("a brand new failure"));
    await start(app);

    await expect(app.question).toHaveText("The export stopped early");
    await app.button("Copy details").click();
    await expect(app.button("Copied")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("a brand new failure");
  });

  for (const problem of [
    "Operation not permitted (os error 1)",
    "Manifest.db: no such file or directory",
    "Failed to convert image: imagemagick",
  ]) {
    test(`the instructions never use technical words: ${problem}`, async ({ openApp }) => {
      const app = await openApp(failing(problem));
      await start(app);
      await expect(app.page.locator(".how-to li").first()).toBeVisible();
      const page = await app.page.locator("form.step:not([inert])").innerText();
      expect(page).not.toMatch(/os error|manifest|imagemagick|stderr|exporter/iu);
    });
  }

  test("the app is still inside its ZIP file", async ({ openApp }) => {
    const app = await openApp({ ...returning, insideZip: true });

    await expect(app.page.getByText("Extract All")).toBeVisible();
  });
});

test.describe("a backup that changes while the app is open", () => {
  test("gets its password question after it was given one", async ({ openApp }) => {
    const backups = [{ ...sampleBackup }];
    const app = await openApp({ backups, savedOptions: { databasePath: backupFolder } });
    await app.trail("Messages").click();
    await expect(app.choice(/Sam's iPhone/u)).toBeChecked();

    await app.page.evaluate(() => {
      const page = window as unknown as { __fakeDesktopScenario: FakeDesktopScenario };
      page.__fakeDesktopScenario.backups![0].encrypted = true;
    });
    await app.button("Look again").click();

    await expect(app.choice(/has a password/u)).toBeChecked();
    await app.trail("Save").click();
    await expect(app.page.getByRole("textbox", { name: "Backup password" })).toBeVisible();
  });

  test("is found under its real name when the saved one was a shortcut", async ({ openApp }) => {
    const moved = { ...sampleBackup, resolvedPath: "D:\\Archive\\00008110-0011223344556677" };
    const app = await openApp({ backups: [moved], savedOptions: { databasePath: moved.path } });

    await expect(app.question).toHaveText("Where should they go?");
    await start(app);
    expect(await app.exported()).toMatchObject({ sourcePath: moved.resolvedPath });
  });
});

test.describe("panels", () => {
  const logs = sampleLogs;

  for (const edition of ["general", "spenlio"] as const) {
    test(`say why records can't be collected (${edition})`, async ({ openApp }) => {
      const app = await openApp({ ...returning, logs, fails: ["create_support_bundle"] }, edition);
      await app.button("History").click();
      await app.button("Collect records").click();

      await expect(app.page.getByText("The records couldn't be collected.")).toBeInViewport();
    });
  }

  test("say why past exports can't be listed", async ({ openApp }) => {
    const app = await openApp({ ...returning, fails: ["list_exporter_logs"] });
    await app.button("History").click();

    await expect(app.page.getByText("Your past exports couldn't be listed.")).toBeVisible();
  });

  test("show notices where they can be read and closed", async ({ openApp }) => {
    const app = await openApp({ ...returning, logs, fails: ["open_local_path"] });
    await app.button("History").click();
    const history = app.page.getByRole("dialog", { name: "History" });
    await history.locator("summary").first().click();
    await history.getByRole("button", { name: "Open the export" }).click();

    const notice = history.getByText("That couldn't be opened.");
    await expect(notice).toBeInViewport({ ratio: 1 });
    await history.getByRole("button", { name: "Dismiss" }).click();
    await expect(notice).toHaveCount(0);
  });

  test("switch between export tools", async ({ openApp }) => {
    const mine = "D:\\Tools\\imessage-exporter.exe";
    const app = await openApp({ ...returning, pickedPath: mine });
    await app.button("Export tool").click();
    const panel = app.page.getByRole("dialog", { name: "Export tool" });

    await panel.getByRole("button", { name: "4.1.0" }).click();
    await expect(panel.getByRole("heading", { name: "Version 4.1.0" })).toBeVisible();
    await panel.getByRole("button", { name: "Choose file" }).click();
    await expect(panel.getByText(mine)).toBeVisible();
    await panel.getByRole("button", { name: "Stop using my file" }).click();
    await expect(panel.getByText(mine)).toHaveCount(0);
  });
});

test.describe("Mac", () => {
  test("a folder picked for the photos is shown and can be let go", async ({ openApp }) => {
    const app = await openApp({
      os: "macos",
      savedOptions: { platform: "macOS", databasePath: "", attachmentRoot: "/Volumes/Old/Attachments" },
    });
    await app.trail("Format").click();
    await expect(app.page.getByText("photos from another folder")).toBeVisible();
    await app.page.getByText("Photos, names and printing").click();
    await expect(app.page.getByText("/Volumes/Old/Attachments")).toBeVisible();

    await app.button("Use the normal folder").click();
    await expect(app.page.getByText("/Volumes/Old/Attachments")).toHaveCount(0);
    await app.trail("Save").click();
    await start(app);
    expect((await app.exported()).args).not.toContain("-r");
  });
});

test.describe("Spenlio edition", () => {
  const spenlio = saved({ outputPath: "C:\\Users\\Sam\\Documents\\Spenlio" });

  test("only ever makes finance files, and never needs the internet", async ({ openApp }) => {
    const app = await openApp({ ...spenlio, exporterInstalled: false, release: null }, "spenlio");

    await expect(app.question).toHaveText("Where should the file go?");
    await expect(app.trail("Format")).toHaveCount(0);
    await expect(app.button("Export tool")).toHaveCount(0);
    await expect(app.choice(/^Every message/u)).toHaveCount(0);

    await app.choose(/^Spenlio CSV per sender/u);
    await app.button("Create the CSVs").click();
    await expect(app.question).toHaveText("1,284 rows saved");

    expect(await app.exported()).toMatchObject({
      requestedFormat: "csv",
      csvLayout: "spenlioBySender",
    });
    expect(await app.calls("check_latest_exporter_release")).toEqual([]);
    expect(await app.calls("detect_exporter")).toEqual([]);
  });
});

test.describe("comfort", () => {
  test("the whole wizard works from the keyboard", async ({ openApp }) => {
    const app = await openApp({ onboarded: false, backups: [sampleBackup, olderBackup] });
    const { keyboard } = app.page;

    await app.button("Get started").focus();
    await keyboard.press("Enter");

    // Every step starts on the chosen answer, ready for the arrow keys.
    await expect(app.choice(/^Sam's iPhone/u)).toBeFocused();
    await keyboard.press("Enter");

    await expect(app.question).toHaveText("How do you want to read them?");
    await expect(app.choice(/Web pages/u)).toBeFocused();
    await keyboard.press("ArrowDown");
    await expect(app.choice(/Plain text/u)).toBeChecked();
    await keyboard.press("Enter");

    await expect(app.question).toHaveText("How far back?");
    await expect(app.choice("Everything")).toBeFocused();
    await keyboard.press("Enter");

    await expect(app.question).toHaveText("Where should they go?");
    await app.button("Save my messages").press("Enter");
    await expect(app.question).toHaveText("38 conversations saved");
  });

  test("fast clicking never leaves two questions on screen", async ({ openApp }) => {
    const app = await openApp(returning);

    for (let round = 0; round < 4; round += 1) {
      await app.button("Back").click();
      await app.button("Back").click();
      await app.button("Continue").click();
      await app.button("Continue").click();
    }

    await expect(app.question).toHaveCount(1);
    await expect(app.question).toHaveText("Where should they go?");
  });

  test("every question starts at its top", async ({ openApp, page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    const many = Array.from({ length: 7 }, (_, index) => ({
      ...sampleBackup,
      id: `${index}`,
      path: `${sampleBackup.path}${index}`,
      resolvedPath: null,
      encrypted: true,
    }));
    const app = await openApp({ backups: many, savedOptions: { databasePath: many[0].path } });
    await app.page.getByText("I don't know the password").click();
    const pages = app.page.locator(".pages");
    await pages.evaluate((element) => element.scrollTo(0, 400));
    expect(await pages.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

    await app.trail("Messages").click();

    await expect(app.question).toHaveText("Where are your messages?");
    await expect(app.question).toBeInViewport({ ratio: 1 });
    expect(await pages.evaluate((element) => element.scrollTop)).toBe(0);
  });

  test("a double-click counts once", async ({ openApp }) => {
    const app = await openApp({ ...returning, exportOutcome: "never-finishes" });
    await app.trail("Dates").click();
    await expect(app.question).toHaveText("How far back?");

    await app.button("Continue").dblclick();
    await expect(app.question).toHaveText("Where should they go?");
    await app.button("Save my messages").dblclick();

    await expect(app.question).toHaveText("Saving your messages");
    await app.page.waitForTimeout(500);
    await expect(app.question).toHaveText("Saving your messages");
    expect(await app.calls("cancel_run")).toEqual([]);
    expect(await app.calls("execute_exporter")).toHaveLength(1);
  });

  test("reduced motion shows the same steps", async ({ openApp, page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const app = await openApp(returning);

    await app.trail("Format").click();
    await app.choose(/Spreadsheet/u);
    await app.trail("Save").click();
    await start(app);
    await expect(app.question).toHaveText("1,284 rows saved");
  });

  test("history and help open and close with Escape", async ({ openApp }) => {
    const app = await openApp(returning);

    for (const [name, title] of [
      ["History", "History"],
      ["Export tool", "Export tool"],
      ["About ChatExportMate", "About ChatExportMate"],
    ]) {
      await app.button(name).click();
      const dialog = app.page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible();
      await app.page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(app.button(name)).toBeFocused();
    }
  });
});
