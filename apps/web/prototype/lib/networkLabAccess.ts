import { useEffect, useState } from "react";
import { backendGet } from "./backendClient";
export function useNetworkLabAuthoringAccess(enabled: boolean): boolean {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setAllowed(false);
      return;
    }
    let alive = true;
    const refresh = () =>
      backendGet<{ allowed: boolean }>("/network-labs/studio/access")
        .then((value) => {
          if (alive) setAllowed(value.allowed);
        })
        .catch(() => {
          if (alive) setAllowed(false);
        });
    void refresh();
    const interval = window.setInterval(() => {
      void refresh();
    }, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      alive = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [enabled]);
  return allowed;
}
