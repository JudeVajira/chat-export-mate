import * as m from "motion/react-m";
import { leave, settle } from "../ui/motion";
import type { FolderState } from "./scene";

const arrive = {
  initial: { opacity: 0, y: 120 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 120, transition: leave },
  transition: settle,
};

export function FolderBack() {
  return (
    <m.div {...arrive} className="folder folder-back">
      <svg viewBox="0 0 400 270">
        <path d="M0 34 Q0 14 20 14 H132 Q144 14 151 24 L160 37 Q166 44 176 44 H380 Q400 44 400 64 V250 Q400 270 380 270 H20 Q0 270 0 250Z" />
      </svg>
    </m.div>
  );
}

export function FolderFront({ label, state }: { label: string; state: FolderState }) {
  return (
    <m.div {...arrive} className="folder folder-front">
      <m.div
        animate={{ rotateX: state === "closed" ? 0 : -26 }}
        className="folder-flap"
        initial={false}
        transition={{ ...settle, delay: state === "closed" ? 0.12 : 0 }}
      >
        <strong>{label}</strong>
      </m.div>
      {state === "closed" ? <SavedMark /> : null}
      {state === "failed" ? (
        <m.span
          animate={{ scale: 1 }}
          className="folder-mark folder-mark--failed"
          initial={{ scale: 0 }}
          transition={settle}
        >
          !
        </m.span>
      ) : null}
    </m.div>
  );
}

/** The one moment worth celebrating: the folder shuts, a tick draws, and a few bubbles pop out. */
function SavedMark() {
  return (
    <>
      <div className="burst">
        {Array.from({ length: 7 }, (_, index) => (
          <i key={index} />
        ))}
      </div>
      <m.span
        animate={{ scale: 1 }}
        className="folder-mark"
        initial={{ scale: 0 }}
        transition={{ ...settle, delay: 0.3 }}
      >
        <svg viewBox="0 0 24 24">
          <m.path
            animate={{ pathLength: 1 }}
            d="M6 12.5 10.5 17 18.5 8"
            initial={{ pathLength: 0 }}
            transition={{ delay: 0.42, duration: 0.28, ease: "easeOut" }}
          />
        </svg>
      </m.span>
    </>
  );
}
