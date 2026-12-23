import { ChevronRight } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

/** Extra settings, tucked away. `changed` stays visible so an active override is never hidden. */
export function More({
  changed = [],
  children,
  label,
  startOpen,
}: {
  changed?: string[];
  children: ReactNode;
  label: string;
  /** Someone asked for exactly this, so open it and bring it into view. */
  startOpen?: boolean;
}) {
  const details = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (startOpen && details.current) {
      details.current.open = true;
      details.current.scrollIntoView({ block: "start" });
    }
  }, [startOpen]);

  return (
    <details className="more" ref={details}>
      <summary>
        <ChevronRight aria-hidden="true" />
        {label}
        {changed.length > 0 ? <span className="more-changed">{changed.join(", ")}</span> : null}
      </summary>
      <div className="more-body">{children}</div>
    </details>
  );
}
