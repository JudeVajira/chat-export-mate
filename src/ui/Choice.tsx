import { LayoutGroup } from "motion/react";
import * as m from "motion/react-m";
import { useId, type ReactNode } from "react";
import { glide } from "./motion";

/**
 * A set of replies to choose from. The chosen one becomes a sent bubble, and the bubble glides
 * from reply to reply as the choice changes.
 */
export function ChoiceGroup({
  children,
  compact = false,
  label,
}: {
  children: ReactNode;
  compact?: boolean;
  label: string;
}) {
  return (
    <LayoutGroup id={useId()}>
      <div aria-label={label} className={`choices ${compact ? "choices--compact" : ""}`} role="radiogroup">
        {children}
      </div>
    </LayoutGroup>
  );
}

export function Choice({
  aside,
  checked,
  children,
  detail,
  name,
  onChoose,
}: {
  aside?: ReactNode;
  checked: boolean;
  children: ReactNode;
  detail?: ReactNode;
  name: string;
  onChoose: () => void;
}) {
  return (
    <label className={`choice ${checked ? "is-checked" : ""}`}>
      <input
        checked={checked}
        data-autofocus={checked || undefined}
        name={name}
        onChange={onChoose}
        type="radio"
      />
      {checked ? (
        <m.span
          aria-hidden="true"
          className="choice-bubble"
          data-answer
          layoutId="bubble"
          style={{ borderRadius: 18 }}
          transition={glide}
        />
      ) : null}
      <span className="choice-text">
        <span className="choice-label">{children}</span>
        {detail ? <span className="choice-detail">{detail}</span> : null}
      </span>
      {aside ? <span className="choice-aside">{aside}</span> : null}
    </label>
  );
}
