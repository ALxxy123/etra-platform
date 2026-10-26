import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, copyFile, writeFile } from "node:fs/promises";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(resolve(root, "package.json"));
const py = dirname(require.resolve("pyodide/package.json"));
const pyOut = resolve(root, "public/labs/runtime/pyodide-0.29.3");
await mkdir(pyOut, { recursive: true });
for (const file of [
  "pyodide.js",
  "pyodide.asm.js",
  "pyodide.asm.wasm",
  "python_stdlib.zip",
  "pyodide-lock.json",
])
  await copyFile(resolve(py, file), resolve(pyOut, file));
const tsOut = resolve(root, "public/labs/runtime/typescript");
await mkdir(tsOut, { recursive: true });
for (const name of ["runner-bootstrap.js", "code-worker.js"])
  await copyFile(
    resolve(root, "public/labs", name),
    resolve(root, "public/labs/runtime", name),
  );
await copyFile(
  require.resolve("typescript/lib/typescript.js"),
  resolve(tsOut, "typescript.js"),
);
for (const [dir, src] of [
  [pyOut, resolve(root, "public/labs/pyodide-LICENSE.txt")],
  [
    tsOut,
    resolve(dirname(require.resolve("typescript/package.json")), "LICENSE.txt"),
  ],
])
  await copyFile(src, resolve(dir, "LICENSE.txt"));
await writeFile(
  resolve(root, "public/labs/runtime/manifest.json"),
  JSON.stringify(
    {
      pyodide: "0.29.3",
      typescript: require("typescript/package.json").version,
      network: "self-hosted static assets only",
    },
    null,
    2,
  ),
);
console.log(
  "Local lab runtimes prepared: Pyodide 0.29.3 + TypeScript. No runtime CDN.",
);
