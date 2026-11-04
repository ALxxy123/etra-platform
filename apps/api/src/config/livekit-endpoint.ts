/** Production always uses TLS. Plain WS is limited to explicit local development. */
export function livekitEndpoint(
  raw: string | undefined,
  environment: string | undefined,
): URL {
  let url: URL;
  try {
    url = new URL(raw ?? "");
  } catch {
    throw new Error("LIVEKIT_URL must be a WebSocket origin");
  }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  const localDevelopment =
    ["development", "test"].includes(environment ?? "") &&
    loopback &&
    url.protocol === "ws:";
  if (
    (url.protocol !== "wss:" && !localDevelopment) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  ) {
    throw new Error(
      "LIVEKIT_URL requires wss; local ws is allowed only on loopback in development/test",
    );
  }
  return url;
}
