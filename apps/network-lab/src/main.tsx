import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createSimulatorClient,
  type LabTransport,
  type SimulatorClient,
} from "@etra/network-core";
import { NetworkSimulator } from "@etra/network-ui";
import "./standalone.css";

function App() {
  const [client, setClient] = useState<SimulatorClient>();
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    const getToken = async () => {
      const saved = sessionStorage.getItem("etra-lab-local-token");
      if (
        saved &&
        (
          await fetch("/api/network-labs/scenarios", {
            headers: { Authorization: `Bearer ${saved}` },
          })
        ).ok
      )
        return saved;
      const r = await fetch("/api/local/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!r.ok) throw new Error("تعذر بدء الجلسة المحلية");
      const { token } = (await r.json()) as { token: string };
      sessionStorage.setItem("etra-lab-local-token", token);
      return token;
    };
    void getToken()
      .then((token) => {
        const request: LabTransport = async <T,>(
          method: "GET" | "POST",
          path: string,
          body?: unknown,
        ): Promise<T> => {
          const res = await fetch(`/api${path}`, {
            method,
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          });
          const json = (await res.json()) as { data: T; error?: string };
          if (!res.ok) throw new Error(json.error ?? "تعذر الاتصال");
          return json.data;
        };
        if (alive) setClient(createSimulatorClient(request));
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : "تعذر بدء الجلسة");
      });
    return () => {
      alive = false;
    };
  }, []);
  return (
    <div className="standalone-page">
      <nav className="standalone-nav">
        <span>
          إترا <small>مساحة التعلّم العملي</small>
        </span>
        <span className="standalone-local">نسخة محلية للتجربة</span>
      </nav>
      {client ? (
        <NetworkSimulator client={client} standalone />
      ) : (
        <p role="status">{error || "جارٍ تجهيز مختبرك…"}</p>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
