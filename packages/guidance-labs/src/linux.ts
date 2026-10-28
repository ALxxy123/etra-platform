/** Stateful teaching shell, NOT bash/a Linux kernel. Never touches the host. */
export type VirtualFile = { content: string; mode: number };
export type LinuxState = {
  cwd: string;
  files: Record<string, VirtualFile>;
  dirs: string[];
  history: string[];
};
const ROOT = "/home/student";
export function createLinux(
  files: { name: string; content: string }[],
): LinuxState {
  const state: LinuxState = { cwd: ROOT, files: {}, dirs: [ROOT], history: [] };
  for (const file of files) {
    const path = resolvePath(ROOT, file.name);
    state.files[path] = { content: file.content, mode: 0o644 };
    const parts = path.split("/");
    for (let i = 3; i < parts.length; i++) {
      const p = parts.slice(0, i).join("/");
      if (!state.dirs.includes(p)) state.dirs.push(p);
    }
  }
  return state;
}
function resolvePath(cwd: string, name: string) {
  const parts = (name.startsWith("/") ? name : cwd + "/" + name).split("/"),
    out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  const path = "/" + out.join("/");
  if (path !== ROOT && !path.startsWith(ROOT + "/"))
    throw Error("المسارات متاحة داخل /home/student فقط");
  return path;
}
function tokenize(line: string) {
  const tokens: string[] = [];
  let word = "",
    quote = "",
    active = false;
  const flush = () => {
    if (active) {
      tokens.push(word);
      word = "";
      active = false;
    }
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"' && i + 1 < line.length)
        word += line[++i];
      else word += c;
      active = true;
    } else if (c === '"' || c === "'") {
      quote = c;
      active = true;
    } else if (/\s/.test(c)) {
      flush();
    } else if (c === "|" || c === ">") {
      flush();
      if (c === ">" && line[i + 1] === ">") {
        tokens.push(">>");
        i++;
      } else tokens.push(c);
    } else {
      word += c;
      active = true;
    }
  }
  if (quote) throw Error("علامة اقتباس غير مغلقة");
  flush();
  return tokens;
}
function modeLabel(n: number) {
  return [0o400, 0o200, 0o100, 0o40, 0o20, 0o10, 0o4, 0o2, 0o1]
    .map((bit, i) => (n & bit ? "rwx"[i % 3] : "-"))
    .join("");
}
export function linuxCommand(
  current: LinuxState,
  line: string,
): { state: LinuxState; output: string; ok: boolean } {
  const state = structuredClone(current);
  state.history = [...state.history, line].slice(-100);
  try {
    if (line.length > 4096) throw Error("الأمر طويل جدًا");
    const tokens = tokenize(line);
    if (tokens.length > 256) throw Error("عدد معاملات كبير");
    const red = tokens.findIndex((t) => t === ">" || t === ">>");
    let redirect: string | undefined,
      append = false;
    if (red >= 0) {
      if (tokens.length !== red + 2)
        throw Error("استخدم وجهة ملف واحدة للتحويل");
      redirect = resolvePath(state.cwd, tokens[red + 1]!);
      append = tokens[red] === ">>";
      tokens.splice(red);
    }
    const segments: string[][] = [[]];
    for (const t of tokens) {
      if (t === "|") {
        if (!segments.at(-1)!.length) throw Error("pipe غير صالح");
        segments.push([]);
      } else segments.at(-1)!.push(t);
    }
    if (segments.length > 8) throw Error("حد pipe هو 8 أوامر");
    const read = (name: string) => {
      const p = resolvePath(state.cwd, name),
        f = state.files[p];
      if (!f) throw Error("لا يوجد ملف: " + name);
      if (!(f.mode & 0o400)) throw Error("Permission denied: " + name);
      return f.content;
    };
    const write = (p: string, content: string) => {
      const parent = p.slice(0, p.lastIndexOf("/"));
      if (!state.dirs.includes(parent)) throw Error("المجلد الأب غير موجود");
      if (state.files[p] && !(state.files[p]!.mode & 0o200))
        throw Error("Permission denied");
      if (state.dirs.includes(p)) throw Error("الوجهة مجلد");
      state.files[p] = { content, mode: state.files[p]?.mode ?? 0o644 };
    };
    let output = "";
    for (const args of segments) {
      const cmd = args.shift();
      if (!cmd) continue;
      const flags = args.filter((a) => a.startsWith("-"));
      const names = args.filter((a) => !a.startsWith("-"));
      const input = () => (names.length ? names.map(read).join("\n") : output);
      const path = () => resolvePath(state.cwd, names[0] ?? ".");
      switch (cmd) {
        case "help":
          output =
            "pwd ls cd cat echo mkdir touch cp mv rm chmod grep head tail wc sort uniq cut find whoami id uname history clear\nSupports quoted arguments, |, >, >>. No sudo, network, packages, bash scripts or host access.";
          break;
        case "pwd":
          output = state.cwd;
          break;
        case "whoami":
          output = "student";
          break;
        case "id":
          output = "uid=1000(student) gid=1000(student)";
          break;
        case "uname":
          output =
            "ETRA teaching shell · virtual filesystem (not a Linux kernel)";
          break;
        case "history":
          output = state.history.map((h, i) => `${i + 1}  ${h}`).join("\n");
          break;
        case "clear":
          output = "";
          break;
        case "echo":
          output = args.join(" ");
          break;
        case "cd": {
          const p = names[0] ? path() : ROOT;
          if (!state.dirs.includes(p)) throw Error("ليس مجلدًا");
          state.cwd = p;
          output = "";
          break;
        }
        case "ls": {
          const p = path();
          if (state.files[p]) {
            output = modeLabel(state.files[p]!.mode) + " " + p;
            break;
          }
          if (!state.dirs.includes(p)) throw Error("المجلد غير موجود");
          const entries = [
            ...state.dirs.filter((d) => d !== p),
            ...Object.keys(state.files),
          ]
            .filter(
              (f) =>
                f.startsWith(p + "/") &&
                !f.slice(p.length + 1).includes("/") &&
                (flags.some((f) => f.includes("a")) ||
                  !f.slice(p.length + 1).startsWith(".")),
            )
            .sort();
          output = entries
            .map((f) =>
              flags.some((v) => v.includes("l"))
                ? `${state.files[f] ? "-" + modeLabel(state.files[f]!.mode) : "drwxr-xr-x"} student ${state.files[f]?.content.length ?? 0} ${f.slice(p.length + 1)}`
                : f.slice(p.length + 1),
            )
            .join("\n");
          break;
        }
        case "cat":
          output = input();
          break;
        case "head":
        case "tail": {
          const n = Number(
            args.includes("-n") ? args[args.indexOf("-n") + 1] : 10,
          );
          if (!Number.isInteger(n) || n < 0 || n > 1000)
            throw Error("عدد صفوف غير صالح");
          const files = args.filter(
            (a, i) => a !== "-n" && args[i - 1] !== "-n",
          );
          const text = files.length ? files.map(read).join("\n") : output;
          const rows = text.trimEnd().split("\n");
          output = (
            cmd === "head" ? rows.slice(0, n) : n === 0 ? [] : rows.slice(-n)
          ).join("\n");
          break;
        }
        case "grep": {
          const pattern = names.shift();
          if (pattern === undefined) throw Error("grep يحتاج نص بحث");
          const rows = input().split("\n"),
            ignore = flags.some((f) => f.includes("i"));
          output = rows
            .map((s, i) => ({ s, i }))
            .filter(({ s }) => {
              const found = (ignore ? s.toLowerCase() : s).includes(
                ignore ? pattern.toLowerCase() : pattern,
              );
              return flags.some((f) => f.includes("v")) ? !found : found;
            })
            .map(({ s, i }) =>
              flags.some((f) => f.includes("n")) ? `${i + 1}:${s}` : s,
            )
            .join("\n");
          break;
        }
        case "wc": {
          const s = input();
          output = flags.includes("-l")
            ? String(s.split("\n").length - (s.endsWith("\n") ? 1 : 0))
            : flags.includes("-c")
              ? String(new TextEncoder().encode(s).length)
              : flags.includes("-w")
                ? String(s.trim() ? s.trim().split(/\s+/).length : 0)
                : `${s.split("\n").length - (s.endsWith("\n") ? 1 : 0)} ${s.trim() ? s.trim().split(/\s+/).length : 0} ${new TextEncoder().encode(s).length}`;
          break;
        }
        case "sort":
          output = input().split("\n").sort().join("\n");
          if (flags.includes("-r"))
            output = output.split("\n").reverse().join("\n");
          break;
        case "uniq":
          output = input()
            .split("\n")
            .filter((s, i, a) => i === 0 || s !== a[i - 1])
            .join("\n");
          break;
        case "cut": {
          const delim = args[args.indexOf("-d") + 1],
            field = Number(args[args.indexOf("-f") + 1]);
          if (
            !args.includes("-d") ||
            !args.includes("-f") ||
            !delim ||
            !Number.isInteger(field) ||
            field < 1
          )
            throw Error("مثال: cut -d , -f 2 file.csv");
          const f = args.filter(
            (a, i) =>
              a !== "-d" &&
              a !== "-f" &&
              args[i - 1] !== "-d" &&
              args[i - 1] !== "-f",
          );
          output = (f.length ? f.map(read).join("\n") : output)
            .split("\n")
            .map((s) => s.split(delim)[field - 1] ?? "")
            .join("\n");
          break;
        }
        case "find": {
          const p = path();
          output = [...state.dirs, ...Object.keys(state.files)]
            .filter((f) => f === p || f.startsWith(p + "/"))
            .sort()
            .join("\n");
          break;
        }
        case "mkdir":
          for (const name of names) {
            const p = resolvePath(state.cwd, name);
            if (state.files[p]) throw Error("يوجد ملف بهذا الاسم");
            const parent = p.slice(0, p.lastIndexOf("/"));
            if (!flags.includes("-p") && !state.dirs.includes(parent))
              throw Error("المجلد الأب غير موجود");
            const parts = p.split("/");
            for (let i = 3; i <= parts.length; i++) {
              const d = parts.slice(0, i).join("/");
              if (!state.dirs.includes(d)) state.dirs.push(d);
            }
          }
          output = "";
          break;
        case "touch":
          for (const name of names) {
            const p = resolvePath(state.cwd, name);
            write(p, state.files[p]?.content ?? "");
          }
          output = "";
          break;
        case "cp":
        case "mv": {
          if (names.length !== 2) throw Error("حدد المصدر والوجهة");
          const from = resolvePath(state.cwd, names[0]!),
            to = resolvePath(state.cwd, names[1]!);
          const dest = state.dirs.includes(to)
            ? to + "/" + from.split("/").pop()
            : to;
          write(dest, read(names[0]!));
          if (cmd === "mv" && from !== dest) delete state.files[from];
          output = "";
          break;
        }
        case "rm":
          for (const name of names) {
            const p = resolvePath(state.cwd, name);
            if (p === ROOT) throw Error("لا يمكن حذف جذر التدريب");
            if (state.dirs.includes(p)) {
              if (!flags.some((f) => f.includes("r")))
                throw Error("حذف مجلد يحتاج -r");
              state.dirs = state.dirs.filter(
                (d) => d !== p && !d.startsWith(p + "/"),
              );
              for (const f of Object.keys(state.files))
                if (f.startsWith(p + "/")) delete state.files[f];
              if (state.cwd === p || state.cwd.startsWith(p + "/"))
                state.cwd = ROOT;
            } else if (state.files[p]) delete state.files[p];
            else if (!flags.some((f) => f.includes("f")))
              throw Error("الملف غير موجود");
          }
          output = "";
          break;
        case "chmod": {
          const mode = names.shift();
          if (!mode || !/^[0-7]{3}$/.test(mode) || !names.length)
            throw Error("مثال: chmod 600 secret.txt");
          for (const name of names) {
            const f = state.files[resolvePath(state.cwd, name)];
            if (!f) throw Error("ملف غير موجود");
            f.mode = parseInt(mode, 8);
          }
          output = "";
          break;
        }
        default:
          throw Error(
            `${cmd}: command not supported. اكتب help. لا يُنفّذ أمر على الجهاز الحقيقي.`,
          );
      }
    }
    if (redirect) {
      write(
        redirect,
        (append ? (state.files[redirect]?.content ?? "") : "") + output + "\n",
      );
      output = "";
    }
    if (
      Object.keys(state.files).length > 100 ||
      state.dirs.length > 100 ||
      Object.values(state.files).reduce((n, f) => n + f.content.length, 0) >
        256000
    )
      throw Error("تجاوز مساحة التدريب المحدودة");
    return { state, output: output.slice(0, 24000), ok: true };
  } catch (e) {
    return {
      state: { ...current, history: state.history },
      output: e instanceof Error ? e.message : "Shell error",
      ok: false,
    };
  }
}
