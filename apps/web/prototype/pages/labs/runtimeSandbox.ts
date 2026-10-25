export type CodeLanguage = "javascript" | "typescript" | "python";
// A separate HTML response is essential: srcdoc/blob would inherit the LMS CSP.
// Only /labs/runner.html permits eval; the LMS document policy stays unchanged.
export function acceptedRuntimeMessage(
  data: unknown,
  nonce: string,
): data is {
  nonce: string;
  type: "status" | "done" | "error";
  text?: string;
  phase?: "loading" | "running";
  lines?: string[];
  error?: string;
} {
  if (!data || typeof data !== "object") return false;
  const d = data as Record<string, unknown>;
  return (
    d.nonce === nonce &&
    ["status", "done", "error"].includes(String(d.type)) &&
    (d.phase === undefined || d.phase === "loading" || d.phase === "running") &&
    (d.text === undefined ||
      (typeof d.text === "string" && d.text.length <= 300)) &&
    (d.error === undefined ||
      (typeof d.error === "string" && d.error.length <= 6000)) &&
    (d.lines === undefined ||
      (Array.isArray(d.lines) &&
        d.lines.length <= 200 &&
        d.lines.every((x) => typeof x === "string" && x.length <= 2000) &&
        d.lines.join("").length <= 26000))
  );
}
