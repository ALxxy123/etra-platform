import { createLocalServer } from "./server";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
if (process.env.NODE_ENV === "production")
  throw new Error(
    "Local sandbox cannot run in production. Use the authenticated @etra/api network-labs module.",
  );
const web = resolve("dist");
const server = createLocalServer(
  resolve(".local/network-lab.sqlite"),
  existsSync(web) ? web : undefined,
);
const listener = server.app.listen(4100, "127.0.0.1", () =>
  console.log("Network Lab API: http://127.0.0.1:4100 (local-only)"),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    listener.close(() => {
      server.close();
      process.exit(0);
    }),
  );
