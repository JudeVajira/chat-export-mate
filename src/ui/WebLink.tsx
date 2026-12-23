import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";

/** Opens in the person's own browser, never inside the app. */
export function WebLink({ children, href }: { children: ReactNode; href: string }) {
  return (
    <a className="web-link" href={href} rel="noreferrer" target="_blank">
      {children}
      <ExternalLink aria-hidden="true" />
    </a>
  );
}
