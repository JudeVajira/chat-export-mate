import * as m from "motion/react-m";
import { useIsPresent, type Variants } from "motion/react";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { leave, settle } from "../ui/motion";

/**
 * Forward steps come in from the right and leave to the left; going back mirrors that. The old
 * question is gone before the new one can be read, so their words never overlap.
 */
const slide: Variants = {
  enter: (direction: number) => ({ opacity: 0, x: 40 * direction }),
  center: { opacity: 1, x: 0, transition: { ...settle, delay: 0.07 } },
  exit: (direction: number) => ({
    opacity: 0,
    x: -24 * direction,
    transition: { ...leave, duration: 0.09 },
  }),
};

export function StepForm({
  children,
  direction,
  id,
  lead,
  onSubmit,
  title,
}: {
  children?: ReactNode;
  direction: number;
  id: string;
  lead?: ReactNode;
  onSubmit?: () => void;
  title: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const arrivedByMoving = useRef(direction !== 0);
  const leaving = !useIsPresent();

  // The page keeps its scroll position between steps. This runs before anything inside the new step
  // asks to be scrolled to.
  useLayoutEffect(() => {
    if (arrivedByMoving.current) {
      form.current?.parentElement?.scrollTo({ top: 0 });
    }
  }, []);

  // Moving between steps puts the keyboard where the answer goes: a field that must be filled in,
  // else the chosen reply, else the question itself.
  useEffect(() => {
    if (arrivedByMoving.current) {
      const find = (selector: string) => form.current?.querySelector<HTMLElement>(selector);
      const target =
        find("[data-autofocus=first]") ?? find("[data-autofocus]") ?? heading.current;
      target?.focus({ preventScroll: true });
    }
  }, []);

  return (
    <m.form
      animate="center"
      aria-hidden={leaving || undefined}
      className="step"
      custom={direction}
      exit="exit"
      id={formId(id)}
      inert={leaving}
      initial="enter"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.();
      }}
      ref={form}
      variants={slide}
    >
      <h1 className="step-title" ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {lead ? <p className="step-lead">{lead}</p> : null}
      {children}
    </m.form>
  );
}

export function formId(step: string): string {
  return `step-${step}`;
}
