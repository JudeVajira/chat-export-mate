const windowsExtendedPrefix = "\\\\?\\";
const windowsNtPrefix = "\\??\\";
const windowsExtendedUncPrefix = "\\\\?\\UNC\\";
const slashExtendedPrefix = "//?/";
const slashExtendedUncPrefix = "//?/UNC/";

export function normalizeLocalPathForDisplay(path: string): string {
  if (path.startsWith(windowsExtendedUncPrefix)) {
    return `\\\\${path.slice(windowsExtendedUncPrefix.length)}`;
  }

  if (path.startsWith(windowsExtendedPrefix)) {
    return path.slice(windowsExtendedPrefix.length);
  }

  if (path.startsWith(windowsNtPrefix)) {
    return path.slice(windowsNtPrefix.length);
  }

  if (path.startsWith(slashExtendedUncPrefix)) {
    return `//${path.slice(slashExtendedUncPrefix.length)}`;
  }

  if (path.startsWith(slashExtendedPrefix)) {
    return path.slice(slashExtendedPrefix.length);
  }

  return path;
}

export function normalizeLocalPathTextForDisplay(text: string): string {
  return replaceAllText(
    replaceAllText(
      replaceAllText(
        replaceAllText(
          replaceAllText(text, windowsExtendedUncPrefix, "\\\\"),
          windowsExtendedPrefix,
          "",
        ),
        windowsNtPrefix,
        "",
      ),
      slashExtendedUncPrefix,
      "//",
    ),
    slashExtendedPrefix,
    "",
  );
}

export function normalizeOptionalLocalPathForDisplay(path: string | null | undefined): string {
  return path ? normalizeLocalPathForDisplay(path) : "";
}

export function pathBasename(path: string): string {
  const parts = normalizeLocalPathForDisplay(path).split(/[\\/]/u).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/** The folder a file sits in, for opening it in the file manager. */
export function parentPath(path: string): string {
  const separator = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return separator > 0 ? path.slice(0, separator) : path;
}

function replaceAllText(value: string, search: string, replacement: string): string {
  return value.split(search).join(replacement);
}
