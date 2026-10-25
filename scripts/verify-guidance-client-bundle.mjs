import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "apps/api/package.json"));
const { LAB_TEMPLATES } = require("@etra/guidance-labs");
const publicNames = new Set(
  LAB_TEMPLATES.flatMap((t) => t.definition.starterFiles.map((f) => f.name)),
);
const needles = [
  ...new Set(
    LAB_TEMPLATES.flatMap((t) => [
      t.definition.solution,
      ...t.definition.solutionFiles
        .filter((f) => !publicNames.has(f.name))
        .map((f) => f.name),
    ]),
  ),
].filter((s) => s.length > 5);
async function walk(dir) {
  return (
    await Promise.all(
      (await readdir(dir, { withFileTypes: true })).map((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
      ),
    )
  ).flat();
}
const files = (await walk(join(root, "apps/web/out/_next/static"))).filter(
  (p) => p.endsWith(".js"),
);
if (!files.length) throw Error("Build the web export before scanning");
for (const path of files) {
  const text = (await readFile(path, "utf8"))
    .replace(/\\u([0-9a-f]{4})/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'");
  if (needles.some((s) => text.includes(s)))
    throw Error(`Private guidance reference found in client chunk: ${path}`);
}
console.log(
  `Public client boundary PASS: ${files.length} JS chunks scanned; default private references not bundled.`,
);
