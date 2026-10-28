/* Dedicated sandbox document, no same-origin privilege, no LMS session access. */
let started = false;
addEventListener("message", async (e) => {
  if (
    e.source !== parent ||
    started ||
    !/^[a-f0-9]{32}$/.test(e.data?.nonce ?? "")
  )
    return;
  started = true;
  const { nonce, job } = e.data;
  const send = (data) => parent.postMessage({ ...data, nonce }, "*");
  try {
    if (job.language === "html") {
      send({type:"status",phase:"running",text:"جارٍ إنشاء المعاينة المحلية…"});
      const doc = new DOMParser().parseFromString(job.code, "text/html");
      const files = Object.fromEntries(
        job.files.map((f) => [f.name, f.content]),
      );
      for (const link of doc.querySelectorAll('link[rel="stylesheet"]')) {
        const name = link.getAttribute("href")?.replace(/^\.\//, "");
        const style = doc.createElement("style");
        style.textContent = files[name] ?? "/* missing local stylesheet */";
        link.replaceWith(style);
      }
      for (const script of doc.querySelectorAll("script[src]")) {
        const name = script.getAttribute("src")?.replace(/^\.\//, "");
        script.removeAttribute("src");
        script.textContent =
          files[name] ??
          'throw new Error("Only local script files are supported")';
      }
      const lines = [];
      let outputSize = 0,
        failed = false;
      const log = (...args) => {
        if (lines.length >= 100 || outputSize >= 24000) return;
        const line = args.map(String).join(" ").slice(0, 2000);
        lines.push(line);
        outputSize += line.length;
        send({ type: "done", lines });
      };
      console.log = log;
      console.error = log;
      console.warn = log;
      window.__etraRuntimeError = (message) => {
        failed = true;
        send({ type: "error", error: String(message).slice(0, 6000), lines });
      };
      const bridge = doc.createElement("script");
      bridge.textContent =
        'addEventListener("error",event=>window.__etraRuntimeError(event.message));';
      doc.head.prepend(bridge);
      document.open();
      document.write("<!doctype html>" + doc.documentElement.outerHTML);
      document.close();
      if (!failed) send({ type: "done", lines });
      return;
    }
    const response = await fetch(new URL("code-worker.js", job.runtimeBase), {
      credentials: "omit",
    });
    if (!response.ok)
      throw Error("ملفات التشغيل غير مجهزة؛ شغّل prepare:lab-runtime");
    const source = await response.text();
    const blob = URL.createObjectURL(
      new Blob([source], { type: "text/javascript" }),
    );
    const worker = new Worker(blob);
    URL.revokeObjectURL(blob);
    let count = 0;
    worker.onmessage = ({ data }) => {
      if (++count > 220) {
        worker.terminate();
        return;
      }
      send(data);
      if (data.type === "done" || data.type === "error") worker.terminate();
    };
    worker.onerror = () => {
      send({ type: "error", error: "تعذر تشغيل البيئة المعزولة", lines: [] });
      worker.terminate();
    };
    worker.postMessage(job);
  } catch (err) {
    send({
      type: "error",
      error: String(err.message ?? err).slice(0, 300),
      lines: [],
    });
  }
});
