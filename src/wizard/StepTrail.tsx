import * as m from "motion/react-m";
import { useLayoutEffect, useRef } from "react";
import { settle } from "../ui/motion";
import { stepNames, type StepId } from "./steps";

/** An answer on its way from the step where it was chosen to its place in the trail. */
export interface Flight {
  step: StepId;
  from: DOMRect;
}

/**
 * The wizard's progress, told as the replies sent so far: answered steps are sent bubbles, the
 * current step is still being typed, and the rest wait their turn.
 */
export function StepTrail({
  answers,
  current,
  flight,
  onOpen,
  reachable,
  steps,
}: {
  answers: Partial<Record<StepId, string | null>>;
  /** `null` while an export runs, when every reply has been sent. */
  current: StepId | null;
  flight: Flight | null;
  onOpen: ((step: StepId) => void) | null;
  reachable: StepId[];
  steps: StepId[];
}) {
  // When space runs out, only long answers are shortened, if there are any.
  const lengthOf = (step: StepId) => answers[step]?.length ?? 0;
  const anyLong = steps.some((step) => lengthOf(step) > SHORT_ANSWER);
  const shrinkFor = (step: StepId) =>
    anyLong ? Math.max(0, lengthOf(step) - SHORT_ANSWER) : 1;

  return (
    <nav aria-label="Steps" className="trail">
      <ol>
        {steps.map((step, index) => {
          const answer = answers[step];
          const sent = step !== current && Boolean(answer) && reachable.includes(step);
          const position = `Step ${index + 1} of ${steps.length}, ${stepNames[step]}`;

          return (
            <m.li
              key={step}
              layout="position"
              style={{ flexShrink: sent ? shrinkFor(step) : 0 }}
              transition={settle}
            >
              {step === current ? (
                <span aria-current="step" aria-label={position} className="reply reply--typing" role="img">
                  <i />
                  <i />
                  <i />
                </span>
              ) : sent && answer ? (
                <SentReply
                  answer={answer}
                  disabled={!onOpen}
                  flight={flight?.step === step ? flight : null}
                  label={`${position}: ${answer}. Change`}
                  onOpen={() => onOpen?.(step)}
                />
              ) : (
                <span aria-label={position} className="reply reply--waiting">
                  {stepNames[step]}
                </span>
              )}
            </m.li>
          );
        })}
      </ol>
    </nav>
  );
}

const SHORT_ANSWER = 12;

function SentReply({
  answer,
  disabled,
  flight,
  label,
  onOpen,
}: {
  answer: string;
  disabled: boolean;
  flight: Flight | null;
  label: string;
  onOpen: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const reply = button.current;
    if (!reply || !flight || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const to = reply.getBoundingClientRect();
    const x = flight.from.right - to.right;
    const y = flight.from.bottom - to.bottom;
    reply.animate(
      [
        { transform: `translate(${x}px, ${y}px) scale(1.25)` },
        { transform: `translate(${x * 0.35}px, ${y * 0.18}px) scale(1.1)`, offset: 0.55 },
        { transform: "none" },
      ],
      { duration: 460, easing: "cubic-bezier(0.22, 0.9, 0.3, 1)" },
    );
  }, [flight]);

  return (
    <button
      aria-label={label}
      className="reply reply--sent"
      disabled={disabled}
      onClick={onOpen}
      ref={button}
      title={answer}
      type="button"
    >
      <span>{answer}</span>
    </button>
  );
}
