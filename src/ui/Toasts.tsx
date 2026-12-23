import { X } from "lucide-react";
import { useEffect } from "react";
import type { Toast } from "../hooks/useToasts";

const VISIBLE_FOR = 9000;

export function Toasts({ onDismiss, toasts }: { onDismiss: (id: number) => void; toasts: Toast[] }) {
  return (
    <div aria-live="polite" className="toasts">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} onDismiss={onDismiss} toast={toast} />
      ))}
    </div>
  );
}

function ToastItem({ onDismiss, toast }: { onDismiss: (id: number) => void; toast: Toast }) {
  useEffect(() => {
    const timeout = window.setTimeout(() => onDismiss(toast.id), VISIBLE_FOR);
    return () => window.clearTimeout(timeout);
  }, [onDismiss, toast.id]);

  return (
    <div className="toast">
      <p>
        {toast.message}
        {toast.detail ? <small>{toast.detail}</small> : null}
      </p>
      <button aria-label="Dismiss" className="icon-button" onClick={() => onDismiss(toast.id)} type="button">
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
