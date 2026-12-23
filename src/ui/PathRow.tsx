import { FolderOpen } from "lucide-react";
import type { ReactNode } from "react";
import { normalizeLocalPathForDisplay } from "../domain/exporter/paths";

/** A real location on this computer, with a way to open it. Long paths shorten in the middle. */
export function PathRow({
  children,
  fileManager,
  onOpen,
  path,
}: {
  children?: ReactNode;
  fileManager?: string;
  onOpen?: () => void;
  path: string;
}) {
  const shown = normalizeLocalPathForDisplay(path);
  const cut = Math.max(shown.lastIndexOf("/"), shown.lastIndexOf("\\"));
  const split = cut > 0 ? cut : 0;

  return (
    <div className="path-row">
      <code className="path" title={shown}>
        <span className="path-start">{shown.slice(0, split)}</span>
        <span className="path-end">{shown.slice(split)}</span>
      </code>
      {onOpen ? (
        <div className="path-actions">
          <button className="link-button" onClick={onOpen} type="button">
            <FolderOpen aria-hidden="true" />
            Show in {fileManager}
          </button>
          {children}
        </div>
      ) : null}
    </div>
  );
}
