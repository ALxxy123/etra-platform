export function runtimeCsp(origin: string): string {
  const url = new URL(origin);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.origin !== origin ||
    url.username ||
    url.password
  )
    throw Error("Invalid runtime origin");
  const assets = origin + "/labs/runtime/";
  return `default-src 'none'; sandbox allow-scripts; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: ${assets}; connect-src ${assets}; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`;
}
