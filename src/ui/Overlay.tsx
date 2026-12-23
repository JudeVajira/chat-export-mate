import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";

/** Older WebKit has no light dismiss, so clicks on the backdrop are handled by hand there. */
const lightDismiss = "closedBy" in HTMLDialogElement.prototype;

/** A native modal: the browser traps focus, closes on Escape and gives focus back afterwards. */
export function Overlay({
  children,
  footer,
  kind,
  lead,
  notices,
  onClose,
  open,
  title,
}: {
  children: ReactNode;
  footer?: ReactNode;
  kind: "drawer" | "dialog";
  lead?: string;
  /** While this is open, the rest of the page can't be read or clicked, notices included. */
  notices?: ReactNode;
  onClose: () => void;
  open: boolean;
  title: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Contents stay in place while the overlay animates away.
  const [opened, setOpened] = useState(open);
  if (open && !opened) {
    setOpened(true);
  }

  useEffect(() => {
    if (open && !dialog.current?.open) {
      dialog.current?.showModal();
    } else if (!open && dialog.current?.open) {
      dialog.current.close();
    }
  }, [open]);

  function closeFromBackdrop(event: MouseEvent) {
    if (!lightDismiss && event.target === event.currentTarget) {
      onClose();
    }
  }

  return (
    <dialog
      {...{ closedby: "any" }}
      aria-labelledby={titleId}
      className={`overlay overlay--${kind}`}
      onClick={closeFromBackdrop}
      onClose={onClose}
      ref={dialog}
    >
      {opened ? (
        <div className="overlay-content">
          <header className="overlay-header">
            <div>
              <h1 id={titleId}>{title}</h1>
              {lead ? <p>{lead}</p> : null}
            </div>
            <button aria-label="Close" className="icon-button" onClick={onClose} type="button">
              <X aria-hidden="true" />
            </button>
          </header>
          <div className="overlay-body">{children}</div>
          {footer ? <footer className="overlay-footer">{footer}</footer> : null}
        </div>
      ) : null}
      {notices}
    </dialog>
  );
}
