import { appName } from "../appEdition";
import { Overlay } from "../ui/Overlay";
import { WebLink } from "../ui/WebLink";

export function AboutDialog({
  onClose,
  open,
  spenlioEdition,
}: {
  onClose: () => void;
  open: boolean;
  spenlioEdition: boolean;
}) {
  return (
    <Overlay
      kind="dialog"
      lead={`Version ${__APP_VERSION__}`}
      onClose={onClose}
      open={open}
      title={`About ${appName}`}
    >
      <dl className="about">
        <dt>Your messages stay here</dt>
        <dd>
          They are read and saved on this computer, and never uploaded. There is no account and no
          tracking.
          {spenlioEdition
            ? ""
            : " The app only goes online to fetch its export tool from GitHub and look for updates to it."}
        </dd>
        <dt>Built on open source</dt>
        <dd>
          {spenlioEdition
            ? "It reads messages and unlocks encrypted backups with ReagentX's open-source libraries."
            : "ReagentX's imessage-exporter makes the web pages and text files. Its libraries read messages for the Spenlio layouts."}
        </dd>
        <dt>Free to use and share</dt>
        <dd>{appName} is free software under the GPL-3.0 licence. It comes without a warranty.</dd>
      </dl>
      <div className="about-links">
        <WebLink href="https://github.com/JudeVajira/chat-export-mate/issues">Report a problem</WebLink>
        <WebLink href="https://github.com/ReagentX/imessage-exporter">imessage-exporter</WebLink>
        <WebLink href="https://www.gnu.org/licenses/gpl-3.0.html">Licence</WebLink>
      </div>
    </Overlay>
  );
}
