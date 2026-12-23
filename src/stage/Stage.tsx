import { AnimatePresence, LayoutGroup, useIsPresent } from "motion/react";
import * as m from "motion/react-m";
import { memo, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { pathBasename } from "../domain/exporter/paths";
import type { ExportOptions } from "../domain/exporter/types";
import { leave, settle } from "../ui/motion";
import { FolderBack, FolderFront } from "./Folder";
import { OWNER, sampleMessages, type SampleMessage } from "./samples";
import { sceneFor, type Scene, type SceneRow, type StageView, type Surface } from "./scene";

const shortDate = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** How the messages sit against the folder. A short table stands higher, so its rows stay in view. */
function poseFor({ folder, rows, surface }: Scene) {
  const short = (surface === "finance" || surface === "senders") && rows.length <= 4;
  switch (folder) {
    case null:
      return { scale: 1, y: 0, opacity: 1 };
    case "open":
      return { scale: 0.68, y: short ? -14 : 0, opacity: 1 };
    case "failed":
      return { scale: 0.68, y: -14, opacity: 1 };
    default:
      return { scale: 0.42, y: 110, opacity: 0 };
  }
}

/**
 * The preview: one set of invented messages that starts on a phone, takes the shape of whatever is
 * being exported, and ends up in the folder.
 */
export const Stage = memo(function Stage({
  awake,
  deviceName,
  options,
  spenlioEdition,
  view,
}: {
  /** The phone's screen lights up once there is a backup to read. */
  awake: boolean;
  deviceName: string;
  options: ExportOptions;
  spenlioEdition: boolean;
  view: StageView;
}) {
  const messages = useMemo(() => sampleMessages(), []);
  const scene = sceneFor(view, options, messages, spenlioEdition);
  const { folder, surface } = scene;
  const asleep = surface === "phone" && !awake;
  const signature = options.customName?.trim() || OWNER;
  const shape = `${surface}-${asleep}-${scene.rows.map((row) => row.message.id).join()}`;

  return (
    <aside aria-label="Preview with example messages" className="stage">
      <div aria-hidden="true" className="stage-floor" data-folder={folder ?? undefined}>
        <AnimatePresence>{folder ? <FolderBack key="back" /> : null}</AnimatePresence>
        {folder === "filling" ? <Arrivals /> : null}

        <m.div
          animate={poseFor(scene)}
          className="object-pose"
          initial={false}
          transition={settle}
        >
          <LayoutGroup>
            <m.div
              className={`object object--${surface} ${asleep ? "is-asleep" : ""}`}
              layout
              layoutDependency={shape}
              style={{ borderRadius: surface === "phone" ? 40 : 12 }}
              transition={settle}
            >
              <m.div
                animate={{ opacity: 1 }}
                className="object-top"
                initial={{ opacity: 0 }}
                key={surface}
                layout="position"
                layoutDependency={shape}
                transition={settle}
              >
                <SurfaceTop deviceName={deviceName} surface={surface} />
              </m.div>
              <ul className="messages">
                <AnimatePresence initial={false}>
                  {withFileNames(scene).map((row, index) =>
                    "file" in row ? (
                      <m.li
                        animate={{ opacity: 1 }}
                        className="file-name"
                        exit={{ opacity: 0, transition: leave }}
                        initial={{ opacity: 0 }}
                        key={row.file}
                        layout="position"
                        layoutDependency={shape}
                        transition={settle}
                      >
                        {row.file}
                      </m.li>
                    ) : (
                      <Message
                        index={index}
                        key={row.message.id}
                        row={row}
                        shape={shape}
                        signature={signature}
                        surface={surface}
                      />
                    ),
                  )}
                </AnimatePresence>
                {scene.rows.every((row) => row.leftOut) ? (
                  <li className="no-messages">None of the examples fall in these dates</li>
                ) : null}
              </ul>
            </m.div>
          </LayoutGroup>
        </m.div>

        <AnimatePresence>
          {folder ? (
            <FolderFront key="front" label={pathBasename(options.outputPath)} state={folder} />
          ) : null}
        </AnimatePresence>
      </div>

      <p className="stage-caption">
        {surface === "phone" ? null : <span>{scene.makes}</span>}
        <small>Example messages</small>
      </p>
    </aside>
  );
});

function Message({
  index,
  row: { leftOut, message },
  shape,
  signature,
  surface,
}: {
  index: number;
  row: SceneRow;
  shape: string;
  signature: string;
  surface: Surface;
}) {
  const item = useRef<HTMLLIElement>(null);
  const mine = message.from === OWNER;
  const bubbles = surface === "phone" || surface === "page";
  const leavingStyle = useLeavingStyle(item);

  return (
    <m.li
      animate={{ opacity: leftOut ? 0.22 : 1, scale: 1 }}
      className={`message on-${surface} ${mine ? "message--mine" : ""} ${
        message.photo ? "message--photo" : ""
      }`}
      exit={{ opacity: 0, scale: 0.9, transition: leave }}
      initial={{ opacity: 0, scale: 0.7 }}
      layout
      layoutDependency={shape}
      ref={item}
      style={{
        ...({ "--order": index } as CSSProperties),
        borderRadius: bubbles ? 16 : 0,
        originX: mine ? 1 : 0,
        originY: 1,
        ...leavingStyle,
      }}
      transition={{
        ...settle,
        // On the phone, messages arrive one after another; later gaps get shorter.
        delay: surface === "phone" ? 0.09 * Math.sqrt(index * 4) : 0,
        layout: settle,
      }}
    >
      <MessageFields message={message} index={index} name={mine ? signature : message.from} shape={shape} surface={surface} />
    </m.li>
  );
}

/**
 * Takes a leaving message out of the layout where it stands, so the others close the gap at once.
 * (`AnimatePresence` can do this itself, but by adding a style tag, which the app's content
 * security policy blocks.)
 */
function useLeavingStyle(item: { current: HTMLElement | null }): CSSProperties {
  const isPresent = useIsPresent();
  const style = useRef<CSSProperties>({});

  if (isPresent) {
    style.current = {};
  } else if (!style.current.position && item.current) {
    const { offsetLeft: left, offsetTop: top, offsetWidth: width } = item.current;
    style.current = { position: "absolute", left, top, width, margin: 0 };
  }
  return style.current;
}

function MessageFields({
  index,
  message,
  name,
  shape,
  surface,
}: {
  index: number;
  message: SampleMessage;
  name: string;
  shape: string;
  surface: Surface;
}) {
  const field = (className: string, content: ReactNode) => (
    <m.span
      className={className}
      key={className}
      layout="position"
      layoutDependency={shape}
      transition={settle}
    >
      {content}
    </m.span>
  );
  const photo = message.photo ? <Photo /> : null;

  switch (surface) {
    case "phone":
      return (
        <>
          {name === "Me" || photo ? null : field("m-from", name)}
          {field("m-text", photo ?? message.text)}
        </>
      );
    case "page":
      return (
        <>
          {field("m-text", photo ?? message.text)}
          {field("m-time", `${name}, ${shortDate.format(message.date)}`)}
        </>
      );
    case "text":
      return (
        <>
          {field("m-time", `${shortDate.format(message.date)} ${clock.format(message.date)}`)}
          {field("m-from", name)}
          {field("m-text", message.photo ? "attachments/IMG_2041.jpeg" : message.text)}
        </>
      );
    case "sheet":
      return (
        <>
          {field("m-from", `${message.from === OWNER ? "Maya" : message.from}.txt`)}
          {field("m-time", String(index * 4 + 3))}
          {field("m-text", message.text)}
        </>
      );
    default:
      return (
        <>
          {field("m-from", name)}
          {field("m-time", isoMinute(message.date))}
          {field("m-id", sampleId(message.id))}
          {field("m-text", message.text)}
        </>
      );
  }
}

function SurfaceTop({ deviceName, surface }: { deviceName: string; surface: Surface }) {
  switch (surface) {
    case "phone":
      return (
        <div className="phone-top">
          <i className="phone-island" />
          <strong>{deviceName}</strong>
        </div>
      );
    case "page":
      return (
        <div className="page-tabs">
          <span className="is-open">Maya.html</span>
          <span>Dad.html</span>
          <span>NORTHBANK.html</span>
        </div>
      );
    case "text":
      return <div className="text-top">Maya.txt</div>;
    case "sheet":
      return (
        <div className="sheet-head sheet-row">
          <span className="m-from">transcript_file</span>
          <span className="m-time">line</span>
          <span className="m-text">text</span>
        </div>
      );
    default:
      return (
        <div className="sheet-head sheet-row">
          <span className="m-from">sender</span>
          <span className="m-time">received_at</span>
          <span className="m-id">message_id</span>
          <span className="m-text">message</span>
        </div>
      );
  }
}

/** Little bubbles dropping into the folder for as long as the export runs. */
function Arrivals() {
  return (
    <div className="arrivals">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}

function Photo() {
  return (
    <svg className="photo" viewBox="0 0 120 80">
      <rect className="photo-sky" height="80" width="120" />
      <circle className="photo-sun" cx="88" cy="26" r="11" />
      <path className="photo-hill" d="M0 58 Q28 36 58 54 T120 44 V80 H0Z" />
      <path className="photo-shore" d="M0 70 Q40 58 120 68 V80 H0Z" />
      <path className="photo-tower" d="M27 60 30 28h8l3 32Z M29 28h10v-6l-5-5-5 5Z" />
    </svg>
  );
}

function withFileNames({ rows, surface }: Scene): Array<SceneRow | { file: string }> {
  if (surface !== "senders") {
    return rows;
  }
  return rows.flatMap((row, index) =>
    row.message.from === rows[index - 1]?.message.from
      ? [row]
      : [{ file: `${row.message.from}.csv` }, row],
  );
}

function isoMinute(date: Date): string {
  const part = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}`;
}

/** Shaped like the start of an Apple message identifier. */
function sampleId(id: string): string {
  const letters = "0123456789ABCDEF";
  return Array.from({ length: 6 }, (_, index) =>
    letters.charAt((id.charCodeAt(index % id.length) * (index + 7)) % 16),
  ).join("");
}
