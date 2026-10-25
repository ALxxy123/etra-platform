import { describe, it, expect } from "vitest";
import { createLinux, linuxCommand } from "./linux";
import { LINUX_FILES } from "./playground";
describe("Stateful isolated teaching shell", () => {
  it("changes directories and supports quoted redirection and piping", () => {
    let s = createLinux(LINUX_FILES);
    let r = linuxCommand(s, "mkdir evidence");
    s = r.state;
    r = linuxCommand(s, 'echo "hello | world" > evidence/report.txt');
    s = r.state;
    expect(linuxCommand(s, "cat evidence/report.txt").output).toBe(
      "hello | world\n",
    );
    s = linuxCommand(s, "cd evidence").state;
    expect(linuxCommand(s, "pwd").output).toBe("/home/student/evidence");
  });
  it("filters actual data, counts rows and changes real virtual permission bits", () => {
    let s = createLinux(LINUX_FILES);
    expect(linuxCommand(s, "grep failed auth.log | wc -l").output).toBe("2");
    s = linuxCommand(s, "chmod 600 secrets.txt").state;
    expect(linuxCommand(s, "ls -l secrets.txt").output).toContain("rw-------");
    s = linuxCommand(s, "chmod 000 secrets.txt").state;
    expect(linuxCommand(s, "cat secrets.txt").ok).toBe(false);
  });
  it("copies, appends, moves and deletes only virtual files", () => {
    let s = createLinux([]);
    for (const cmd of [
      "echo first > a.txt",
      "echo second >> a.txt",
      "cp a.txt b.txt",
      "mv b.txt c.txt",
      "rm a.txt",
    ]) {
      const r = linuxCommand(s, cmd);
      expect(r.ok, cmd).toBe(true);
      s = r.state;
    }
    expect(linuxCommand(s, "cat c.txt").output).toBe("first\nsecond\n");
    expect(linuxCommand(s, "cat a.txt").ok).toBe(false);
  });
  it("rejects host paths, external tools, unlimited files, and malformed input without partial mutation", () => {
    const s = createLinux([]);
    for (const cmd of [
      "cd /",
      "cat ../../etc/passwd",
      "curl https://example.com",
      "sudo whoami",
      'echo "unterminated',
      "mkdir a | unsupported",
    ]) {
      expect(linuxCommand(s, cmd).ok, cmd).toBe(false);
    }
    expect(s.dirs).toEqual(["/home/student"]);
    expect(linuxCommand(s, "rm -rf /home/student").ok).toBe(false);
    expect(
      linuxCommand(
        s,
        "touch " + Array.from({ length: 101 }, (_, i) => `f${i}.txt`).join(" "),
      ).ok,
    ).toBe(false);
  });
  it("keeps sessions separate and handles nonrecursive deletion and directory removal", () => {
    const s = createLinux([]),
      a = linuxCommand(s, "mkdir private").state;
    expect(linuxCommand(s, "cd private").ok).toBe(false);
    expect(linuxCommand(a, "rm private").ok).toBe(false);
    expect(linuxCommand(a, "rm -r private").state.dirs).toEqual([
      "/home/student",
    ]);
  });
});
