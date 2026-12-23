import { useCallback, useRef, useState } from "react";

export interface Toast {
  id: number;
  message: string;
  /** What the system said, for anyone looking into it. */
  detail: string | null;
}

/** Short notices for problems that have no place of their own on screen. */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const lastId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  /** Say what didn't work in plain words; the cause is shown underneath. */
  const notify = useCallback((message: string, cause?: unknown) => {
    const detail = cause === undefined ? null : cause instanceof Error ? cause.message : String(cause);
    const id = ++lastId.current;
    setToasts((current) => [
      ...current.filter((toast) => toast.message !== message).slice(-2),
      { id, message, detail },
    ]);
  }, []);

  return { toasts, notify, dismiss };
}

export type Notify = ReturnType<typeof useToasts>["notify"];
