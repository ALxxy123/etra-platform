import { useEffect, useState } from "react";
import { backendGet } from "./backendClient";
export function useGuidanceLabAuthoringAccess(enabled: boolean) {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setAllowed(false);
      return;
    }
    let live = true;
    const refresh = () =>
      backendGet<{ allowed: boolean }>("/guidance-labs/studio/access")
        .then((a) => {
          if (live) setAllowed(a.allowed);
        })
        .catch(() => {
          if (live) setAllowed(false);
        });
    void refresh();
    const interval = setInterval(() => void refresh(), 30000);
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [enabled]);
  return allowed;
}
