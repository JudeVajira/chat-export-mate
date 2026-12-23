import { useEffect, useRef } from "react";

export function useWindowFocus(onFocus: () => void) {
  const latest = useRef(onFocus);
  useEffect(() => {
    latest.current = onFocus;
  });

  useEffect(() => {
    const handleFocus = () => latest.current();
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, []);
}
