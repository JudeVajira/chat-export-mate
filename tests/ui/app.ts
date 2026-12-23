import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { builtApp, type Edition } from "./buildEditions";
import {
  installFakeDesktop,
  sampleRelease,
  type FakeDesktopCall,
  type FakeDesktopScenario,
} from "./fakeDesktop";

export { expect };

const origin = "http://app.localhost";
const contentTypes: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".woff2": "font/woff2",
};
const securityPolicy = JSON.parse(
  readFileSync(new URL("../../src-tauri/tauri.conf.json", import.meta.url), "utf8"),
).app.security.csp as string;

/** The app as a person sees it: a question, choices, and one main button. */
export class App {
  readonly question: Locator;

  constructor(readonly page: Page) {
    this.question = page.getByRole("heading", { level: 1 });
  }

  button(name: string | RegExp): Locator {
    return this.page.getByRole("button", { name });
  }

  choice(name: string | RegExp): Locator {
    return this.page.getByRole("radio", { name });
  }

  /** Clicks where a person would, on the reply itself rather than its hidden input. */
  async choose(name: string | RegExp): Promise<void> {
    await this.page.locator("label.choice").filter({ has: this.choice(name) }).click();
    await expect(this.choice(name)).toBeChecked();
  }

  trail(step: string): Locator {
    return this.page.getByRole("navigation", { name: "Steps" }).getByRole("button", {
      name: new RegExp(`, ${step}:`, "u"),
    });
  }

  async calls(command: string): Promise<Array<Record<string, unknown>>> {
    const calls = await this.page.evaluate(
      () => (window as unknown as { __fakeDesktopCalls: FakeDesktopCall[] }).__fakeDesktopCalls,
    );
    return calls
      .filter((call) => call.command === command)
      .map((call) => (call.args as { request?: Record<string, unknown> }).request ?? {});
  }

  /** What the last export was asked to do. */
  async exported(): Promise<Record<string, unknown>> {
    await expect.poll(async () => (await this.calls("execute_exporter")).length).toBeGreaterThan(0);
    return (await this.calls("execute_exporter")).at(-1) ?? {};
  }
}

type OpenApp = (scenario?: FakeDesktopScenario, edition?: Edition) => Promise<App>;

export const test = base.extend<{ openApp: OpenApp }>({
  openApp: async ({ page }, use) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") {
        problems.push(message.text());
      }
    });

    await use(async (scenario = {}, edition = "general") => {
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url());
        const file = join(builtApp(edition), url.pathname === "/" ? "index.html" : url.pathname);
        if (url.origin !== origin) {
          problems.push(`The interface tried to reach ${url.origin}`);
          return route.abort();
        }
        return existsSync(file)
          ? route.fulfill({
              body: readFileSync(file),
              contentType: contentTypes[extname(file)],
              headers: { "content-security-policy": securityPolicy },
            })
          : route.fulfill({ status: 204 });
      });
      await page.addInitScript(installFakeDesktop, { scenario, defaultRelease: sampleRelease });
      await page.goto(origin);
      return new App(page);
    });

    expect(problems, "errors, blocked content or network requests").toEqual([]);
  },
});
