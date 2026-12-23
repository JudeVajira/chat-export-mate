import { ArrowLeft, ArrowRight, CircleAlert, History, Info, Square, Wrench } from "lucide-react";
import { AnimatePresence, LazyMotion, MotionConfig, domMax } from "motion/react";
import { useMemo, useRef, useState } from "react";
import { appEdition, appName, isSpenlioEdition } from "./appEdition";
import { backupName } from "./domain/exporter/backups";
import {
  issuesFor,
  usesStructuredCsvExport,
  validateExportOptions,
} from "./domain/exporter/commandBuilder";
import { rollDateRange } from "./domain/exporter/dateRange";
import type { FriendlyError } from "./domain/exporter/errors";
import { fileManagerName, isMacHost } from "./domain/exporter/platformDefaults";
import type { ExportOptions } from "./domain/exporter/types";
import { useBackups } from "./hooks/useBackups";
import { useExportOptions } from "./hooks/useExportOptions";
import { useExportRun } from "./hooks/useExportRun";
import { useExporterTool } from "./hooks/useExporterTool";
import { useHistory } from "./hooks/useHistory";
import { useOutputFolder } from "./hooks/useOutputFolder";
import { useToasts } from "./hooks/useToasts";
import { useWindowFocus } from "./hooks/useWindowFocus";
import { hasCompletedOnboarding, markOnboardingComplete } from "./onboardingState";
import { AboutDialog } from "./panels/AboutDialog";
import { HistoryPanel } from "./panels/HistoryPanel";
import { ToolPanel } from "./panels/ToolPanel";
import {
  openLocalPath,
  selectAttachmentFolder,
  selectDatabaseFile,
  selectOutputFolder,
} from "./services/tauriBridge";
import { Stage } from "./stage/Stage";
import type { StageView } from "./stage/scene";
import { Toasts } from "./ui/Toasts";
import {
  FailedView,
  RunningView,
  SavedView,
  StoppedView,
  savedLead,
  savedTitle,
} from "./wizard/RunViews";
import { formId, StepForm } from "./wizard/StepForm";
import { StepTrail, type Flight } from "./wizard/StepTrail";
import {
  answerFor,
  blockerFor,
  landingStep,
  stepsFor,
  type StepFacts,
  type StepId,
} from "./wizard/steps";
import { FormatStep } from "./wizard/steps/FormatStep";
import { RangeStep } from "./wizard/steps/RangeStep";
import { SaveStep } from "./wizard/steps/SaveStep";
import { SourceStep } from "./wizard/steps/SourceStep";

const steps = stepsFor(appEdition);

const questions: Record<StepId, { title: string; lead?: string }> = {
  source: {
    title: "Where are your messages?",
    lead: "This app reads a backup: a copy of what's on the iPhone, kept on this computer.",
  },
  format: { title: "How do you want to read them?" },
  range: { title: "How far back?" },
  save: {
    title: isSpenlioEdition ? "Where should the file go?" : "Where should they go?",
  },
};

/** A button that puts something right. */
interface Fix {
  label: string;
  /** Tells people what this button is for, when the instructions don't. */
  hint?: string;
  run: () => void;
}

type Panel = "history" | "tool" | "about" | null;

export default function App() {
  const { dismiss, notify, toasts } = useToasts();
  const { options, snapshot, update } = useExportOptions(notify);
  const ready = snapshot !== null;
  const backups = useBackups({ options, update, ready, notify });
  const folder = useOutputFolder(options, ready);
  const tool = useExporterTool({ enabled: !isSpenlioEdition, snapshot });
  // A password belongs to one backup, so picking another one starts with an empty box.
  const [typed, setTyped] = useState({ backup: "", password: "" });
  const password = typed.backup === options.databasePath ? typed.password : "";
  const [panel, setPanel] = useState<Panel>(null);
  const history = useHistory(panel === "history");
  const run = useExportRun({
    options,
    password,
    tool,
    checkFolder: folder.check,
    onFinished: () => {
      setTyped({ backup: "", password: "" });
      folder.refresh();
    },
  });

  const [welcome, setWelcome] = useState(() => !hasCompletedOnboarding());
  const [chosenStep, setChosenStep] = useState<StepId | null>(null);
  const [furthest, setFurthest] = useState(0);
  const [direction, setDirection] = useState(0);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [nudge, setNudge] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const facts: StepFacts = {
    options,
    backup: backups.selected,
    folder: folder.access,
    issues: useMemo(
      () => validateExportOptions(tool.executablePath, options, { backupPassword: password }),
      [options, password, tool.executablePath],
    ),
  };

  // Wait for the saved choices, and for a saved backup to be found, before picking a first step.
  // After the welcome page that is always the first question, even if answers were filled in.
  const settled = ready && facts.backup.state !== "checking";
  const landed = useRef<StepId | null>(null);
  if (settled && !landed.current) {
    landed.current = welcome ? steps[0] : landingStep(steps, facts);
  }
  const step = chosenStep ?? landed.current;
  const position = step ? steps.indexOf(step) : 0;
  const reach = Math.max(furthest, landed.current ? steps.indexOf(landed.current) : 0, position);
  const reachable = steps.filter(
    (_, index) =>
      index <= reach && steps.slice(0, index).every((earlier) => blockerFor(earlier, facts) === null),
  );

  const outcome = run.phase.kind === "finished" ? run.phase.outcome : null;
  const running = run.phase.kind === "running";
  const fileManager = fileManagerName(snapshot);

  // Someone may have made a backup, plugged in a drive or slept past midnight in the meantime.
  useWindowFocus(() => {
    if (!ready || welcome || run.phase.kind !== "idle") {
      return;
    }
    update((current) => rollDateRange(current));
    // On every step, because a backup made in the meantime may have a password now.
    void backups.refresh(true);
    if (step === "save") {
      folder.refresh();
    }
  });

  function open(next: StepId, from: Flight | null = null) {
    const nextPosition = steps.indexOf(next);
    setDirection(nextPosition >= position ? 1 : -1);
    setFurthest(Math.max(reach, nextPosition));
    setFlight(from);
    setNudge(null);
    setGuideOpen(false);
    setChosenStep(next);
    run.reset();
  }

  function showGuide() {
    open("source");
    setGuideOpen(true);
  }

  async function advance() {
    if (!step) {
      return;
    }

    // The drive may be plugged in by now, so a folder that was refused gets another look.
    const refused = step === "save" && facts.folder?.writable === false;
    const access = refused ? await folder.check().catch(() => facts.folder) : facts.folder;
    const blocker = blockerFor(step, { ...facts, folder: access });
    if (blocker) {
      setNudge(blocker);
      return;
    }

    if (step === "save") {
      save();
      return;
    }

    const answer = document.querySelector(`#${formId(step)} [data-answer]`);
    open(steps[position + 1], answer && { step, from: answer.getBoundingClientRect() });
  }

  /** Runs the export, with any answers the same click changed. */
  function save(changes: Partial<ExportOptions> = {}) {
    update(changes);
    setDirection(1);
    setNudge(null);
    setFlight(null);
    if (issuesFor(facts.issues, "backupPassword").length > 0) {
      // It is forgotten after every export, so trying again starts with typing it.
      open("save");
      return;
    }
    void run.start(changes);
  }

  async function changeFolder() {
    if (await pick(selectOutputFolder, (outputPath) => ({ outputPath }))) {
      open("save");
    }
  }

  /** The buttons that solve a problem. The first is the one its instructions lead to. */
  function fixesFor({ recovery }: FriendlyError): Fix[] {
    const anotherFolder = { label: "Choose another folder", run: () => void changeFolder() };

    switch (recovery) {
      case "source":
        return [{ label: "Choose a backup", run: () => open("source") }];
      case "range":
        return [
          { label: "Change the dates", run: () => open("range") },
          {
            label: "Try all dates",
            hint: "In a hurry? Press “Try all dates” to get the messages from every day.",
            run: () => save({ dateRange: "all", startDate: "", endDate: "" }),
          },
        ];
      case "person":
        return [
          { label: "Change the name", run: () => open("range") },
          {
            label: "Save everyone",
            hint: "Or press “Save everyone” to leave nobody out.",
            run: () => save({ conversationFilter: "" }),
          },
        ];
      case "password":
        return [
          {
            label: "Enter the password",
            run: () => {
              // It may have been given a password after it was picked.
              update({ encryptedBackup: true });
              open("save");
            },
          },
        ];
      case "folder":
        return [anotherFolder];
      case "space":
        return options.format === "csv" || options.copyMethod === "disabled"
          ? [anotherFolder]
          : [
              anotherFolder,
              {
                label: "Leave out photos",
                hint: "No USB drive? Press “Leave out photos”. You still get all the words.",
                run: () => save({ copyMethod: "disabled" }),
              },
            ];
      case "photos":
        return [{ label: "Keep photos as they are", run: () => save({ copyMethod: "clone" }) }];
      case "attachments":
        return [
          { label: "Use the normal folder", run: () => save({ attachmentRoot: "" }) },
          { label: "Go back", run: () => open("save") },
        ];
      case "tool":
        return [{ label: "Open Export tool", run: () => setPanel("tool") }];
      case "retry":
        return [
          { label: "Try again", run: () => save() },
          { label: "Go back", run: () => open("save") },
        ];
    }
  }

  function change(changes: Partial<ExportOptions>) {
    setNudge(null);
    update(changes);
  }

  async function openPath(path: string) {
    try {
      await openLocalPath(path);
    } catch (error) {
      notify("That couldn't be opened. It may have been moved or deleted since.", error);
    }
  }

  async function pick(
    picker: () => Promise<string | null>,
    apply: (path: string) => Partial<ExportOptions>,
  ) {
    try {
      const path = await picker();
      if (path) {
        change(apply(path));
      }
      return path !== null;
    } catch (error) {
      notify("The window for choosing a file or folder didn't open. Try once more.", error);
      return false;
    }
  }

  const view: StageView = welcome
    ? { kind: "welcome" }
    : running
      ? { kind: "running" }
      : outcome
        ? { kind: outcome.kind }
        : { kind: "step", step: step ?? "source" };

  const tone = view.kind === "welcome" || step === "source" ? "messages" : options.format;
  const onMac = snapshot !== null && isMacHost(snapshot);
  /** The messages on this computer can be read directly, without a backup. */
  const canReadMac = !isSpenlioEdition && onMac;
  const hasSource = canReadMac || backups.backups.length > 0;
  const readsMac = options.platform === "macOS";
  const deviceName = readsMac
    ? "Messages"
    : facts.backup.state === "ready"
      ? backupName(facts.backup.backup)
      : "Your iPhone";

  function renderPage() {
    if (welcome) {
      return (
        <StepForm
          direction={direction}
          id="welcome"
          key="welcome"
          lead={
            isSpenlioEdition
              ? "Turn a copy of your iPhone, called a backup, into a file of your bank and business texts that Spenlio can read. That file is called a CSV."
              : "Turn a copy of your iPhone, called a backup, into web pages, text or a spreadsheet you can keep."
          }
          onSubmit={() => {
            markOnboardingComplete();
            setDirection(1);
            setWelcome(false);
          }}
          title={isSpenlioEdition ? "Your SMS, ready for Spenlio." : "Your messages, saved for good."}
        >
          <ul className="promises">
            <li>Everything happens on this computer.</li>
            <li>There is no account, and nothing is uploaded.</li>
            <li>Your phone and your backup are never changed.</li>
          </ul>
        </StepForm>
      );
    }

    if (run.phase.kind === "running") {
      return (
        <StepForm
          direction={direction}
          id="running"
          key="running"
          title={isSpenlioEdition ? "Making your CSV" : "Saving your messages"}
        >
          <RunningView phase={run.phase} status={run.status} />
        </StepForm>
      );
    }

    if (outcome?.kind === "saved") {
      return (
        <StepForm
          direction={direction}
          id="saved"
          key="saved"
          lead={savedLead(outcome)}
          onSubmit={() => void openPath(outcome.outputPath)}
          title={savedTitle(outcome)}
        >
          <SavedView onOpenPath={openPath} options={options} outcome={outcome} />
        </StepForm>
      );
    }

    if (outcome?.kind === "stopped") {
      return (
        <StepForm
          direction={direction}
          id="stopped"
          key="stopped"
          lead={
            usesStructuredCsvExport(options) || !outcome.outputPath
              ? "No file was made, and nothing you had before was changed."
              : "Some messages may already be saved here, but not all of them. Press Start again to save the full set."
          }
          onSubmit={() => save()}
          title="You stopped it"
        >
          <StoppedView fileManager={fileManager} onOpenPath={openPath} outcome={outcome} />
        </StepForm>
      );
    }

    if (outcome?.kind === "failed") {
      return (
        <StepForm
          direction={direction}
          id="failed"
          key="failed"
          lead={outcome.error.explanation}
          onSubmit={fixesFor(outcome.error)[0].run}
          title={outcome.error.title}
        >
          <FailedView
            hints={fixesFor(outcome.error).flatMap((fix) => fix.hint ?? [])}
            onMac={onMac}
            onMakeBackup={showGuide}
            onOpenPath={openPath}
            outcome={outcome}
          />
        </StepForm>
      );
    }

    if (!step) {
      return null;
    }

    return (
      <StepForm
        direction={direction}
        id={step}
        key={step}
        lead={
          step === "source" && canReadMac
            ? "Pick what to read. Nothing in it changes."
            : questions[step].lead
        }
        onSubmit={() => void advance()}
        title={questions[step].title}
      >
        {step === "source" ? (
          <SourceStep
            canReadMac={canReadMac}
            backups={backups}
            fileManager={fileManager}
            guideOpen={guideOpen}
            onMac={onMac}
            onOpenPath={openPath}
            onPickDatabase={() =>
              void pick(selectDatabaseFile, (databasePath) => ({ platform: "macOS", databasePath }))
            }
            options={options}
            update={change}
          />
        ) : step === "format" ? (
          <FormatStep
            fileManager={fileManager}
            onOpenPath={openPath}
            onPickAttachments={() =>
              void pick(selectAttachmentFolder, (attachmentRoot) => ({ attachmentRoot }))
            }
            options={options}
            update={change}
          />
        ) : step === "range" ? (
          <RangeStep canFilterPeople={!isSpenlioEdition} options={options} update={change} />
        ) : (
          <SaveStep
            fileManager={fileManager}
            folder={folder}
            onMakeBackup={showGuide}
            onOpenPath={openPath}
            onPasswordChange={(value) => {
              setNudge(null);
              setTyped({ backup: options.databasePath ?? "", password: value });
            }}
            onPickFolder={() => void pick(selectOutputFolder, (outputPath) => ({ outputPath }))}
            options={options}
            password={password}
            spenlioEdition={isSpenlioEdition}
            tool={tool}
            update={change}
          />
        )}
      </StepForm>
    );
  }

  function renderActions() {
    if (welcome) {
      return <Primary form="welcome">Get started</Primary>;
    }
    if (running) {
      return (
        <button
          className="soft-button soft-button--large"
          disabled={run.phase.kind === "running" && run.phase.stopping}
          onClick={run.stop}
          type="button"
        >
          <Square aria-hidden="true" />
          Stop
        </button>
      );
    }
    if (outcome?.kind === "saved") {
      return (
        <>
          <Primary form="saved" icon={null}>
            Open folder
          </Primary>
          <button className="soft-button soft-button--large" onClick={() => open("save")} type="button">
            Make another export
          </button>
        </>
      );
    }
    if (outcome) {
      const [main, other] =
        outcome.kind === "failed"
          ? fixesFor(outcome.error)
          : [{ label: "Start again" }, { label: "Go back", run: () => open("save") }];
      return (
        <>
          <Primary form={outcome.kind} icon={null}>
            {main.label}
          </Primary>
          {other ? (
            <button className="soft-button soft-button--large" onClick={other.run} type="button">
              {other.label}
            </button>
          ) : null}
        </>
      );
    }
    if (!step) {
      return null;
    }

    if (step === "source" && !hasSource) {
      return (
        <>
          <button
            className="primary-button primary-button--large"
            disabled={backups.scanning}
            onClick={() => void backups.lookAgain()}
            type="button"
          >
            {backups.scanning ? "Looking…" : "Look again"}
          </button>
          <button
            className="soft-button soft-button--large"
            onClick={() => void backups.chooseFolder()}
            type="button"
          >
            I have one in another folder
          </button>
        </>
      );
    }

    const last = step === "save";
    return (
      <>
        <Primary form={step} icon={last ? null : undefined}>
          {last ? startLabel(options) : "Continue"}
        </Primary>
        {position > 0 ? (
          <button
            className="soft-button soft-button--large"
            onClick={() => open(steps[position - 1])}
            type="button"
          >
            <ArrowLeft aria-hidden="true" />
            Back
          </button>
        ) : null}
        <p aria-live="assertive" className="nudge">
          {nudge}
        </p>
      </>
    );
  }

  const notices = <Toasts onDismiss={dismiss} toasts={toasts} />;

  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user">
        <div className="toned" data-tone={tone}>
          <div className="app">
            <div className="desk">
              <header className="app-bar">
                <span className="brand">
                  <svg aria-hidden="true" viewBox="0 0 28 28">
                    <path d="M9 2h10a7 7 0 0 1 7 7v7a7 7 0 0 1-7 7H11c-2 2.4-4.6 3.2-7.6 3.2C5 24.6 5.3 23 5.2 21.5A7 7 0 0 1 2 16V9a7 7 0 0 1 7-7Z" />
                    <path className="brand-arrow" d="M14 7.5v8.5m-3.8-3.6 3.8 3.8 3.8-3.8" />
                  </svg>
                  {appName}
                </span>
                <span className="app-menu">
                  <button className="quiet-button" onClick={() => setPanel("history")} type="button">
                    <History aria-hidden="true" />
                    History
                  </button>
                  {isSpenlioEdition ? null : (
                    <button className="quiet-button" onClick={() => setPanel("tool")} type="button">
                      <Wrench aria-hidden="true" />
                      Export tool
                      {tool.updateAvailable ? <i aria-label="Update available" className="dot" role="img" /> : null}
                    </button>
                  )}
                  <button
                    aria-label={`About ${appName}`}
                    className="icon-button"
                    onClick={() => setPanel("about")}
                    type="button"
                  >
                    <Info aria-hidden="true" />
                  </button>
                </span>
              </header>

              {snapshot?.inside_zip ? (
                <p className="problem launch-warning">
                  <CircleAlert aria-hidden="true" />
                  <span>
                    This app is still inside its ZIP file. Open your Downloads folder, right-click the
                    ZIP file and choose <strong>Extract All</strong>. Open the app from the new folder,
                    then close this one.
                  </span>
                </p>
              ) : null}

              {welcome || !step ? (
                <div className="trail" />
              ) : (
                <StepTrail
                  answers={Object.fromEntries(steps.map((id) => [id, answerFor(id, facts)]))}
                  current={running || outcome ? null : step}
                  flight={flight}
                  onOpen={running ? null : open}
                  reachable={reachable}
                  steps={steps}
                />
              )}

              <main className="pages">
                <AnimatePresence custom={direction} initial={false}>
                  {renderPage()}
                </AnimatePresence>
              </main>

              <footer className="actions" onClickCapture={ignoreDoubleClick}>
                {renderActions()}
              </footer>
            </div>

            <Stage
              awake={welcome || (ready && (readsMac || facts.backup.state === "ready"))}
              deviceName={deviceName}
              options={options}
              spenlioEdition={isSpenlioEdition}
              view={view}
            />
          </div>

          <HistoryPanel
            logs={history.logs}
            notices={panel === "history" ? notices : null}
            onClose={() => setPanel(null)}
            onOpenPath={openPath}
            open={panel === "history"}
            problem={history.problem}
            tool={tool}
          />
          {isSpenlioEdition ? null : (
            <ToolPanel
              fileManager={fileManager}
              notices={panel === "tool" ? notices : null}
              onClose={() => setPanel(null)}
              onOpenPath={openPath}
              open={panel === "tool"}
              options={options}
              tool={tool}
            />
          )}
          <AboutDialog onClose={() => setPanel(null)} open={panel === "about"} spenlioEdition={isSpenlioEdition} />
          {panel === "history" || panel === "tool" ? null : notices}
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}

function Primary({
  children,
  form,
  icon = <ArrowRight aria-hidden="true" />,
}: {
  children: React.ReactNode;
  form: string;
  icon?: React.ReactNode;
}) {
  return (
    <button className="primary-button primary-button--large" form={formId(form)} type="submit">
      {children}
      {icon}
    </button>
  );
}

/**
 * Each press puts another button in the same place. The second half of a double-click would land
 * on it, such as on Stop right after Save.
 */
function ignoreDoubleClick(event: React.MouseEvent) {
  if (event.detail > 1) {
    event.preventDefault();
    event.stopPropagation();
  }
}

function startLabel(options: ExportOptions): string {
  if (!usesStructuredCsvExport(options)) {
    return "Save my messages";
  }
  return options.csvLayout === "spenlioBySender" ? "Create the CSVs" : "Create the CSV";
}
