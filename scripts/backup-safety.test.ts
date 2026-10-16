import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const bash =
  process.platform === "win32"
    ? "C:/Program Files/Git/bin/bash.exe"
    : "/bin/bash";
const roots: string[] = [];
const unix = (path: string) => path.replaceAll("\\", "/");
afterEach(() =>
  roots
    .splice(0)
    .forEach((path) => rmSync(path, { recursive: true, force: true })),
);

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "etra-backup-safety-"));
  roots.push(root);
  const bin = join(root, "bin");
  const output = join(root, "backups");
  const temporary = join(root, "temporary");
  [bin, output, temporary].forEach((path) => mkdirSync(path));
  const stub = (name: string, source: string) =>
    writeFileSync(
      join(bin, name),
      `#!/usr/bin/env bash\nset -eu\n${source}\n`,
      { mode: 0o700 },
    );
  stub("date", "echo 20261016-120000");
  stub(
    "pg_dump",
    `for arg in "$@"; do case "$arg" in --file=*) target="\${arg#--file=}";; esac; done
printf 'private database contents' > "$target"
[ "$MODE" != dump-failure ]`,
  );
  stub(
    "pg_restore",
    `if [ "$1" = --list ]; then
  printf '1; TABLE DATA public users owner\\n'
  [ "$MODE" != list-failure ]
else
  printf '%s\\n' "$@" > "$RESTORE_CALL"
  [ "$MODE" != restore-failure ]
fi`,
  );
  stub(
    "gpg",
    `target=''
while [ "$#" -gt 0 ]; do
  if [ "$1" = --output ]; then target="$2"; shift; fi
  shift
done
cat >/dev/null
printf 'ciphertext' > "$target"
[ "$MODE" != encryption-failure ]`,
  );
  const archive = join(root, "input.dump.gpg");
  writeFileSync(archive, "existing ciphertext");
  const restoreCall = join(root, "restore-call");
  function run(kind: "backup" | "restore", mode = "success") {
    return spawnSync(
      bash,
      [
        "-c",
        'if command -v cygpath >/dev/null; then STUB_DIR="$(cygpath -u "$STUB_DIR")"; TMPDIR="$(cygpath -u "$TMPDIR")"; export TMPDIR; fi; export PATH="$STUB_DIR:$PATH"; bash "$SCRIPT" "$ARCHIVE"',
      ],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          STUB_DIR: unix(bin),
          SCRIPT: unix(resolve(`scripts/${kind}-db.sh`)),
          ARCHIVE: unix(archive),
          BACKUP_DIR: unix(output),
          TMPDIR: unix(temporary),
          BACKUP_DATABASE_URL: "postgresql://unused",
          BACKUP_ENCRYPTION_PASSPHRASE: "test-only",
          BACKUP_MIN_TABLES: "1",
          RESTORE_DATABASE_URL: "postgresql://unused",
          RESTORE_CONFIRM: "yes",
          MODE: mode,
          RESTORE_CALL: unix(restoreCall),
          GITHUB_OUTPUT: "",
        },
      },
    );
  }
  return { run, output, temporary, restoreCall };
}

describe("backup and restore failure safety (stubbed tools; no database access)", () => {
  it.each(["dump-failure", "list-failure", "encryption-failure"])(
    "removes plaintext and partial ciphertext after %s",
    (mode) => {
      const test = fixture();
      const result = test.run("backup", mode);
      expect(result.status, result.stderr).not.toBe(0);
      expect(readdirSync(test.output)).toEqual([]);
    },
  );
  it("publishes only a complete encrypted archive and preserves it on a timestamp collision", () => {
    const test = fixture();
    const first = test.run("backup");
    expect(first.status, first.stderr).toBe(0);
    const files = readdirSync(test.output);
    expect(files).toEqual(["etra-20261016-120000.dump.gpg"]);
    const archive = join(test.output, files[0]);
    writeFileSync(archive, "previous good backup");
    expect(test.run("backup").status).not.toBe(0);
    expect(readFileSync(archive, "utf8")).toBe("previous good backup");
    expect(readdirSync(test.output)).toEqual(files);
  });
  it.each(["encryption-failure", "list-failure"])(
    "does not restore after %s and cleans decrypted data",
    (mode) => {
      const test = fixture();
      expect(test.run("restore", mode).status).not.toBe(0);
      expect(existsSync(test.restoreCall)).toBe(false);
      expect(readdirSync(test.temporary)).toEqual([]);
    },
  );
  it.each(["success", "restore-failure"])(
    "cleans restore workspace after %s and stops on SQL errors",
    (mode) => {
      const test = fixture();
      const result = test.run("restore", mode);
      expect(result.status, result.stderr).toBe(mode === "success" ? 0 : 1);
      expect(readFileSync(test.restoreCall, "utf8")).toContain(
        "--exit-on-error",
      );
      expect(readdirSync(test.temporary)).toEqual([]);
    },
  );
});
