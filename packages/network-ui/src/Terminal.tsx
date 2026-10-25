import { useEffect, useRef, useState } from "react";
import type { CliResult } from "@etra/network-core";
import "@xterm/xterm/css/xterm.css";

export function DeviceTerminal({
  deviceId,
  prompt,
  onCommand,
  disabled,
}: {
  deviceId: string;
  prompt: string;
  onCommand: (line: string) => Promise<CliResult>;
  disabled: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const commandRef = useRef(onCommand);
  commandRef.current = onCommand;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let cleanup = () => {};
    void Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")])
      .then(([{ Terminal }, { FitAddon }]) => {
        if (cancelled || !host.current) return;
        const terminal = new Terminal({
          cursorBlink: true,
          fontSize: 13,
          fontFamily: "Consolas, ui-monospace, monospace",
          convertEol: true,
          scrollback: 1200,
          theme: {
            background: "#131024",
            foreground: "#e8e5f4",
            cursor: "#b6a0ff",
            selectionBackground: "#5234b788",
          },
        });
        const fit = new FitAddon();
        terminal.loadAddon(fit);
        terminal.open(host.current);
        fit.fit();
        let line = "",
          currentPrompt = prompt,
          busy = false,
          historyIndex = 0;
        const history: string[] = [];
        terminal.writeln("ETRA Network Simulator · supported commands: ?");
        terminal.writeln(
          "Enter commands on this simulated device. Ctrl+C cancels input.",
        );
        terminal.write(`${currentPrompt} `);
        const replace = (text: string) => {
          terminal.write(`\r\x1b[2K${currentPrompt} ${text}`);
          line = text;
        };
        // Paste is consumed as data, never as escape codes; lines are sent sequentially.
        let queue = Promise.resolve();
        const consume = async (data: string) => {
          if (disabledRef.current) return;
          if (data === "\x1b[A" || data === "\x1b[B") {
            historyIndex = Math.max(
              0,
              Math.min(
                history.length,
                historyIndex + (data === "\x1b[A" ? -1 : 1),
              ),
            );
            replace(history[historyIndex] ?? "");
            return;
          }
          if (data.startsWith("\x1b")) return;
          for (const char of data.replace(/\r\n/g, "\r")) {
            if (disabledRef.current || cancelled) return;
            if (char === "\r" || char === "\n") {
              terminal.write("\r\n");
              const submitted = line;
              line = "";
              if (submitted.trim()) {
                history.push(submitted);
                historyIndex = history.length;
              }
              busy = true;
              try {
                const response = await commandRef.current(submitted);
                currentPrompt = response.prompt;
                if (response.output) terminal.writeln(response.output);
              } catch (error) {
                terminal.writeln(
                  `% ${error instanceof Error ? error.message : "Request failed"}`,
                );
              } finally {
                busy = false;
                if (!cancelled) terminal.write(`${currentPrompt} `);
              }
            } else if (char === "\x7f" || char === "\b") {
              if (line.length) {
                line = line.slice(0, -1);
                terminal.write("\b \b");
              }
            } else if (char === "\x03") {
              terminal.writeln("^C");
              line = "";
              terminal.write(`${currentPrompt} `);
            } else if (char === "\x1a") {
              replace("end");
              terminal.write("\r\n");
              const response = await commandRef.current("end");
              currentPrompt = response.prompt;
              line = "";
              terminal.write(`${currentPrompt} `);
            } else if (char >= " " && char <= "~" && line.length < 256) {
              line += char;
              terminal.write(char);
            }
          }
        };
        const data = terminal.onData((value) => {
          if (!busy) queue = queue.then(() => consume(value)).catch(() => {});
        });
        const resize = new ResizeObserver(() => {
          if (!cancelled) fit.fit();
        });
        resize.observe(host.current);
        setReady(true);
        cleanup = () => {
          data.dispose();
          resize.disconnect();
          terminal.dispose();
        };
      })
      .catch(() => {
        if (!cancelled) setReady(false);
      });
    return () => {
      cancelled = true;
      cleanup();
    };
    // A device switch/reset remounts the terminal, while React state updates preserve it.
  }, [deviceId]);
  return (
    <div className="etra-lab-terminal-shell" dir="ltr">
      <div className="etra-lab-terminal-caption">
        <span className="etra-lab-led" /> CLI ·{" "}
        <bdi>{deviceId.toUpperCase()}</bdi>
        <span>Enter ↵ · history ↑↓</span>
      </div>
      <div
        className="etra-lab-terminal"
        ref={host}
        aria-label={`Terminal ${deviceId.toUpperCase()}`}
      />
      {!ready && <p className="etra-lab-terminal-loading">Loading terminal…</p>}
    </div>
  );
}
