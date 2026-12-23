import { describe, expect, it } from "vitest";
import {
  describeProbeSource,
  getActivatableManagedVersions,
  getInstallActionLabel,
  isCustomExporterProbe,
} from "./manager";

const managed = { found: true, managed: true, source: "managed" };
const custom = { found: true, source: "custom" };
const onPath = { found: true, source: "path" };

describe("export tool helpers", () => {
  it("labels the install button from what is there now", () => {
    expect(getInstallActionLabel({ found: false }, false)).toBe("Install now");
    expect(getInstallActionLabel(managed, true)).toBe("Update");
    expect(getInstallActionLabel(managed, false)).toBe("Reinstall");
    expect(getInstallActionLabel(custom, true)).toBe("Install the app's own copy");
  });

  it("says where the tool came from", () => {
    expect(describeProbeSource(managed)).toBe("Installed and looked after by this app");
    expect(describeProbeSource(custom)).toBe("A file you chose");
    expect(describeProbeSource(onPath)).toBe("Found on this computer");
    expect(isCustomExporterProbe(custom)).toBe(true);
    expect(isCustomExporterProbe(onPath)).toBe(false);
  });

  it("offers every stored version except the one in use", () => {
    expect(
      getActivatableManagedVersions({
        installRoot: "store",
        activeVersion: "4.2.0",
        installedVersions: ["4.2.0", "4.1.0", "4.0.0"],
      }),
    ).toEqual(["4.1.0", "4.0.0"]);
  });
});
