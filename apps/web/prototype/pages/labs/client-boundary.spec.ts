import { it, describe, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const require = createRequire(resolve("apps/web/package.json"));
describe("private guidance template browser boundary", () => {
  it("browser entry exports utilities without the template registry or private references", () => {
    const client = require("@etra/guidance-labs/browser");
    expect(client.LAB_TEMPLATES).toBeUndefined();
    expect(client.templateById).toBeUndefined();
    expect(client.filesSchema).toBeDefined();
  });
  it("loading browser utilities does not evaluate server template modules", () => {
    const code = `const r=require('node:module').createRequire(process.cwd()+'/apps/web/package.json'); r('@etra/guidance-labs/browser'); console.log(JSON.stringify(Object.keys(require.cache).filter(p=>p.endsWith('templates.js'))));`;
    expect(
      JSON.parse(
        execFileSync(process.execPath, ["-e", code], { encoding: "utf8" }),
      ),
    ).toEqual([]);
  });
  it("application source imports only the public entry, never the server barrel", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
      );
    for (const p of walk(resolve("apps/web/prototype")).filter(
      (p) => /\.tsx?$/.test(p) && !p.endsWith(".spec.ts"),
    )) {
      expect(readFileSync(p, "utf8"), p).not.toMatch(
        /["']@etra\/guidance-labs["']/,
      );
    }
  });
});
