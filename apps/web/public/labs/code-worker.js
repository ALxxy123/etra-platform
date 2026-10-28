/* Runs only in an opaque sandbox frame. Not a same-origin LMS worker. */
self.onmessage = async ({ data: job }) => {
  const lines = [];
  let size = 0;
  const print = (...items) => {
    if (lines.length >= 200 || size >= 24000) return;
    const line = items
      .map((v) => {
        try {
          return typeof v === "string" ? v : (JSON.stringify(v) ?? String(v));
        } catch {
          return String(v);
        }
      })
      .join(" ")
      .slice(0, 2000);
    lines.push(line);
    size += line.length;
  };
  try {
    if (
      !job ||
      !["javascript", "typescript", "python"].includes(job.language) ||
      typeof job.code !== "string" ||
      job.code.length > 128000 ||
      typeof job.stdin !== "string" ||
      job.stdin.length > 8000
    )
      throw Error("Invalid runtime input");
    const base = new URL(job.runtimeBase);
    if (
      !["http:", "https:"].includes(base.protocol) ||
      base.pathname !== "/labs/runtime/" ||
      base.search ||
      base.hash
    )
      throw Error("Invalid runtime assets");
    if (job.language === "python") {
      importScripts(base.href + "pyodide-0.29.3/pyodide.js");
      self.postMessage({ type: "status", phase: "loading", text: "جارٍ تحميل Python المحلي… مهلة التحميل منفصلة عن تنفيذ برنامجك." });
      const py = await loadPyodide({
        indexURL: base.href + "pyodide-0.29.3/",
        stdout: print,
        stderr: print,
      });
      for (const f of job.files ?? []) {
        if (
          !/^[\w.-]+(?:\/[\w.-]+)*$/.test(f.name) ||
          f.name.split("/").includes("..")
        )
          continue;
        const path = "/home/pyodide/" + f.name;
        py.FS.mkdirTree(path.slice(0, path.lastIndexOf("/")));
        py.FS.writeFile(path, f.content);
      }
      py.globals.set("_etra_stdin", job.stdin);
      await py.runPythonAsync(
        'import sys, io, os\nos.chdir("/home/pyodide")\nsys.stdin=io.StringIO(_etra_stdin)\nsys.argv=["main.py"]',
      );
      self.postMessage({type:"status",phase:"running",text:"اكتمل تحميل Python؛ جارٍ تنفيذ البرنامج…"});
      const result = await py.runPythonAsync(job.code);
      if (result !== undefined && result !== null) {
        print(String(result));
        result?.destroy?.();
      }
    } else {
      let code = job.code;
      if (job.language === "typescript") {
        importScripts(base.href + "typescript/typescript.js");
        const output = ts.transpileModule(code, {
          reportDiagnostics: true,
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            // Emit ordinary scripts without the deprecated module=None option in TS 6.
            module: ts.ModuleKind.ESNext,
            moduleDetection: ts.ModuleDetectionKind.Legacy,
          },
        });
        const errors = (output.diagnostics ?? []).filter(
          (d) => d.category === ts.DiagnosticCategory.Error,
        );
        if (errors.length)
          throw Error(
            errors
              .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))
              .join("\n"),
          );
        code = output.outputText;
      }
      const inputLines = job.stdin ? job.stdin.split("\n") : [];
      self.postMessage({type:"status",phase:"running",text:"جارٍ تنفيذ البرنامج…"});
      let cursor = 0;
      const input = () => {
        if (cursor >= inputLines.length) throw Error("stdin exhausted");
        return inputLines[cursor++];
      };
      const AsyncFunction = Object.getPrototypeOf(
        async function () {},
      ).constructor;
      const result = await new AsyncFunction(
        "input",
        "files",
        "console",
        '"use strict";\n' + code,
      )(
        input,
        Object.freeze(
          Object.fromEntries((job.files ?? []).map((f) => [f.name, f.content])),
        ),
        Object.freeze({
          log: print,
          warn: print,
          error: print,
          info: print,
          table: print,
        }),
      );
      if (result !== undefined) print(result);
    }
    self.postMessage({ type: "done", lines });
  } catch (e) {
    self.postMessage({
      type: "error",
      lines,
      error: String(e?.message ?? e).slice(0, 6000),
    });
  }
  self.close();
};
