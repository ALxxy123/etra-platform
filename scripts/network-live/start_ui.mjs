import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const viteRequire = createRequire(require.resolve("vitest/package.json"));
const { createServer } = await import(
  pathToFileURL(viteRequire.resolve("vite")).href
);
const server = await createServer({
  configFile: "scripts/network-live/preview/vite.config.mjs",
});
await server.listen();
server.printUrls();
