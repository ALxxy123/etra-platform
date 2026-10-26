import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
const require = createRequire(resolve("apps/web/package.json"));
async function run(
  language: string,
  code: string,
  stdin = "",
  files: { name: string; content: string }[] = [],
) {
  const messages: { type: string; lines?: string[]; error?: string }[] = [];
  const py = require("pyodide");
  const self: {
    onmessage?: (e: { data: unknown }) => Promise<void>;
    postMessage: (m: (typeof messages)[number]) => void;
    close: () => void;
  } = { postMessage: (m) => messages.push(m), close: () => {} };
  runInNewContext(
    readFileSync(resolve("apps/web/public/labs/code-worker.js"), "utf8"),
    {
      self,
      URL,
      Uint8Array,
      ts: require("typescript"),
      importScripts: () => {},
      loadPyodide: (options: Record<string, unknown>) =>
        py.loadPyodide({
          ...options,
          indexURL: dirname(require.resolve("pyodide/package.json")) + "/",
        }),
    },
  );
  await self.onmessage!({
    data: {
      language,
      code,
      stdin,
      files,
      runtimeBase: "https://etra.example/labs/runtime/",
    },
  });
  return messages.at(-1)!;
}
describe("actual local language execution", () => {
  it("runs JS with stdin and file contents, not fixed canned responses", async () => {
    const r = await run(
      "javascript",
      'console.log(Number(input())+Number(input())); console.log(files["data.txt"]);',
      "7\n8",
      [{ name: "data.txt", content: "fixture" }],
    );
    expect(r.type).toBe("done");
    expect(r.lines).toEqual(["15", "fixture"]);
  });
  it("compiles TypeScript syntax and captures real errors", async () => {
    expect(
      (
        await run(
          "typescript",
          "const total: number = 4+6; console.log(total);",
        )
      ).lines,
    ).toEqual(["10"]);
    expect((await run("typescript", "const x: = ;")).type).toBe("error");
    // The worker executes a script, not an npm/module environment.
    expect((await run("typescript", 'import { value } from "unavailable-package"; console.log(value);')).type).toBe("error");
    expect(
      (await run("javascript", 'throw new Error("student failure")')).error,
    ).toBe("student failure");
  });
  it("limits console output and rejects unknown runtimes", async () => {
    const r = await run(
      "javascript",
      'for(let i=0;i<10000;i++)console.log("x".repeat(2000));',
    );
    expect(r.lines!.join("").length).toBeLessThanOrEqual(26000);
    expect((await run("bash", "whoami")).type).toBe("error");
  });
  it("runs real CPython/WASM with virtual files and stdin", async () => {
    const r = await run(
      "python",
      'import csv, statistics\nrows=list(csv.DictReader(open("sales.csv")))\nprint(sum(int(r["amount"]) for r in rows))\nprint(input())',
      "hello",
      [{ name: "sales.csv", content: "amount\n120\n80\n160\n" }],
    );
    expect(r.error).toBeUndefined();
    expect(r.lines).toEqual(["360", "hello"]);
  });
});
