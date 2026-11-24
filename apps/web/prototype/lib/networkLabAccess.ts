import { useEffect, useState } from "react";
import { backendGet } from "./backendClient";
/**
 * Whether the signed-in user should see a network-lab menu entry.
 * `/network-labs/live/access`: Cisco labs (assigned mentor, or a student with an available lab).
 * `/network-labs/studio/access`: the guidance simulator studio for assigned mentors.
 */
export function useNetworkLabAuthoringAccess(
  enabled: boolean,
  path: "/network-labs/live/access" | "/network-labs/studio/access" = "/network-labs/live/access",
): boolean {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setAllowed(false);
      return;
    }
    let alive = true;
    const refresh = () =>
      backendGet<{ allowed: boolean }>(path)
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
  }, [enabled, path]);
  return allowed;
}
