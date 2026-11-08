/** Disposable REAL PostgreSQL + LiveKit + ETRA API. Never reads deployment env files. */
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  openSync,
  existsSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:net";

const root = fileURLToPath(new URL("../", import.meta.url));
const apiRequire = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
);
const runTests = process.argv.includes("--test");
const runLoad = process.argv.includes("--load");
const suffix = randomUUID().slice(0, 8);
mkdirSync(join(root, "tmp"), { recursive: true });
const directory = mkdtempSync(join(root, "tmp", "classroom-private-"));
const databaseContainer = `etra-classroom-db-${suffix}`;
const livekitContainer = `etra-classroom-media-${suffix}`;
const turnContainer = `etra-classroom-turn-${suffix}`;
const networkName = `etra-classroom-network-${suffix}`;
let ownedNetwork = false;
const livekitImage =
  "livekit/livekit-server@sha256:25cd902de7cacbd5f1f779f6a6ac1eae20ba8f56b0935934ce6b0ab80d1e3d20";
const turnImage =
  "coturn/coturn@sha256:bbefd3e1fdfdc0d58770fe01b581fd8b00d9f3a5580d00acb77cf719a6bc78e3";
const ownedContainers = [];
let api;
let cleaning;
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|PNPM_HOME|HOME)$/i.test(
      key,
    ),
  ),
);
Object.assign(env, {
  NODE_ENV: "development",
  REDIS_ENABLED: "false",
  SCHEDULER_ENABLED: "true",
  LIVE_CLASSROOM_ENABLED: "true",
  // Meetings' isolated guest flow is exercised by the real browser scenario.
  LIVE_MEETING_GUESTS_ENABLED: "true",
  API_BIND_HOST: "127.0.0.1",
  JWT_ACCESS_SECRET: randomBytes(32).toString("hex"),
  PAYMENT_GATEWAY: "mock",
  LIFECYCLE_MODE: "off",
  WEB_DIST: join(root, "apps/web/out"),
  NEXT_PUBLIC_API_URL: "/api",
  NEXT_PUBLIC_WS_URL: "",
  NEXT_PUBLIC_SENTRY_DSN: "",
  NEXT_PUBLIC_POSTHOG_KEY: "",
  POSTGRES_PASSWORD: randomBytes(24).toString("hex"),
  POSTGRES_USER: "etra_private",
  POSTGRES_DB: "etra_classroom_private",
  LIVEKIT_API_KEY: `local-${suffix}`,
  LIVEKIT_API_SECRET: randomBytes(32).toString("hex"),
  CLASSROOM_TEST_TURN_PASSWORD: randomBytes(32).toString("hex"),
});

function command(executable, args, options = {}) {
  return (
    execFileSync(executable, args, {
      cwd: directory,
      env,
      stdio: "pipe",
      ...options,
    })
      ?.toString()
      .trim() ?? ""
  );
}
function pnpm(args, options = {}) {
  // Spawn Node directly; avoid cmd.exe interpolation and inherited deployment env.
  const executable = process.platform === "win32" ? "where.exe" : "which";
  const entry = command(executable, ["pnpm"])
    .split(/\r?\n/)
    .find((path) => /pnpm(?:\.cmd)?$/.test(path));
  if (!entry) throw new Error("pnpm is required");
  const pnpmJs =
    process.platform === "win32"
      ? join(resolve(entry, ".."), "node_modules/pnpm/bin/pnpm.cjs")
      : entry;
  return command(process.execPath, [pnpmJs, ...args], {
    cwd: root,
    ...options,
  });
}
async function port() {
  return new Promise((accept, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const value = server.address().port;
      server.close(() => accept(value));
    });
  });
}
async function until(check, label, limit = 60_000) {
  const deadline = Date.now() + limit;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch {
      /* startup is asynchronous */
    }
    await new Promise((accept) => setTimeout(accept, 500));
  }
  throw new Error(
    `${label} did not become ready; see local run logs in ${directory}`,
  );
}
function runAsync(executable, args, timeoutMs) {
  return new Promise((accept) => {
    const child = spawn(executable, args, { env, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.once("exit", (status) => {
      clearTimeout(timer);
      accept({ status, stdout, stderr });
    });
  });
}
/** Samples container CPU/memory/network (local Docker, NOT the production VPS). */
function startSampler(file, names) {
  let stopped = false;
  const loop = async () => {
    while (!stopped) {
      const sample = spawnSync("docker", ["stats", "--no-stream", "--format", "{{json .}}", ...names], { env, encoding: "utf8", windowsHide: true });
      if (sample.status === 0) {
        for (const line of sample.stdout.split(/\r?\n/).filter(Boolean))
          writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...JSON.parse(line) })}\n`, { flag: "a" });
      }
      await new Promise((accept) => setTimeout(accept, 2_000));
    }
  };
  void loop();
  return () => {
    stopped = true;
  };
}
async function cleanup() {
  if (cleaning) return cleaning;
  cleaning = (async () => {
    if (api && api.exitCode === null) {
      api.kill();
      await new Promise((accept) => {
        api.once("exit", accept);
        setTimeout(accept, 5_000).unref();
      });
    }
    // Only containers successfully created by this invocation are removed.
    for (const name of ownedContainers.reverse()) {
      try {
        const captured = spawnSync("docker", ["logs", name], {
          env,
          encoding: "utf8",
          windowsHide: true,
        });
        const raw = (captured.stdout ?? "") + (captured.stderr ?? "");
        const safe = raw
          .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[redacted-jwt]")
          .replaceAll(env.LIVEKIT_API_SECRET, "[redacted]")
          .replaceAll(env.POSTGRES_PASSWORD, "[redacted]")
          .replaceAll(env.CLASSROOM_TEST_TURN_PASSWORD, "[redacted]");
        writeFileSync(join(directory, `${name}.log`), safe);
      } catch {
        /* logs are optional and never affect container cleanup */
      }
      try {
        command("docker", ["rm", "-f", "-v", name]);
      } catch {
        /* never target other containers */
      }
    }
    if (ownedNetwork) {
      try {
        command("docker", ["network", "rm", networkName]);
      } catch {
        /* never remove another network */
      }
    }
  })();
  return cleaning;
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    void cleanup().finally(() => process.exit(0));
  });

try {
  command("docker", ["info", "--format", "{{.ServerVersion}}"]);
  const dbPort = await port();
  const apiPort = await port();
  const mediaPort = await port();
  const rtcPort = await port();
  const udpPort = await port();
  const turnPort = await port();
  env.PORT = String(apiPort);
  env.WEB_ORIGIN = `http://127.0.0.1:${apiPort}`;
  env.API_PUBLIC_URL = `${env.WEB_ORIGIN}/api`;
  env.LIVEKIT_URL = `ws://127.0.0.1:${mediaPort}`;
  env.DATABASE_URL = `postgresql://etra_private:${env.POSTGRES_PASSWORD}@127.0.0.1:${dbPort}/etra_classroom_private`;
  env.MIGRATE_DATABASE_URL = env.DATABASE_URL;
  env.TEST_DATABASE_URL = env.DATABASE_URL;

  console.log(
    "Starting disposable loopback-only PostgreSQL and LiveKit services…",
  );
  command("docker", [
    "network",
    "create",
    "--label",
    "io.etra.classroom-private=true",
    networkName,
  ]);
  ownedNetwork = true;
  command("docker", [
    "run",
    "-d",
    "--name",
    databaseContainer,
    "--label",
    "io.etra.classroom-private=true",
    "--tmpfs",
    "/var/lib/postgresql/data",
    "-p",
    `127.0.0.1:${dbPort}:5432`,
    "-e",
    "POSTGRES_PASSWORD",
    "-e",
    "POSTGRES_USER",
    "-e",
    "POSTGRES_DB",
    "postgres:17-alpine",
  ]);
  ownedContainers.push(databaseContainer);
  // TURN/TCP avoids Docker Desktop ICE hairpinning; relay UDP stays in this Docker network.
  const turnConfig = join(directory, "turnserver.conf");
  writeFileSync(
    turnConfig,
    `listening-port=${turnPort}\nrealm=etra-classroom.local\nlt-cred-mech\nuser=local:${env.CLASSROOM_TEST_TURN_PASSWORD}\nfingerprint\nno-tls\nno-dtls\nno-cli\nno-multicast-peers\nmin-port=50000\nmax-port=50100\nrelay-threads=1\ntotal-quota=20\nlog-file=stdout\nsimple-log\n`,
    { mode: 0o600 },
  );
  command("docker", [
    "run",
    "-d",
    "--name",
    turnContainer,
    "--label",
    "io.etra.classroom-private=true",
    "--network",
    networkName,
    "--user",
    "0:0",
    "-p",
    `127.0.0.1:${turnPort}:${turnPort}`,
    "--mount",
    `type=bind,source=${turnConfig},target=/etc/coturn/turnserver.conf,readonly`,
    turnImage,
    "-c",
    "/etc/coturn/turnserver.conf",
  ]);
  ownedContainers.push(turnContainer);
  env.LIVEKIT_CONFIG = `port: ${mediaPort}\nbind_addresses: [0.0.0.0]\nrtc:\n  tcp_port: ${rtcPort}\n  udp_port: ${udpPort}\n  use_external_ip: false\n  turn_servers:\n    - host: 127.0.0.1\n      port: ${turnPort}\n      protocol: tcp\n      username: local\n      credential: ${env.CLASSROOM_TEST_TURN_PASSWORD}\nkeys:\n  ${env.LIVEKIT_API_KEY}: ${env.LIVEKIT_API_SECRET}\nlogging:\n  level: warn\n`;
  command("docker", [
    "run",
    "-d",
    "--name",
    livekitContainer,
    "--label",
    "io.etra.classroom-private=true",
    "--network",
    networkName,
    "-p",
    `127.0.0.1:${mediaPort}:${mediaPort}`,
    "-e",
    "LIVEKIT_CONFIG",
    livekitImage,
  ]);
  ownedContainers.push(livekitContainer);
  await until(
    () =>
      command("docker", [
        "exec",
        databaseContainer,
        "pg_isready",
        "-U",
        "etra_private",
      ]).includes("accepting connections"),
    "PostgreSQL",
  );
  await until(
    async () => (await fetch(`http://127.0.0.1:${mediaPort}`)).ok,
    "LiveKit",
  );

  console.log(
    "Applying repository migrations to the newly created disposable database…",
  );
  const migrationLog = openSync(join(directory, "migrations.log"), "w");
  command(
    process.execPath,
    [
      apiRequire.resolve("prisma/build/index.js"),
      "migrate",
      "deploy",
      "--config",
      join(root, "apps/api/prisma.config.ts"),
    ],
    { stdio: ["ignore", migrationLog, migrationLog] },
  );
  if (
    !process.argv.includes("--skip-build") ||
    !existsSync(join(root, "apps/api/dist/main.js"))
  ) {
    console.log("Building the actual ETRA API and web application…");
    const log = openSync(join(directory, "build.log"), "w");
    pnpm(["build"], {
      env: { ...env, NODE_ENV: "production", LIVE_CLASSROOM_ENABLED: "false" },
      stdio: ["ignore", log, log],
      timeout: 600_000,
    });
  }

  if (runTests) {
    console.log(
      "Testing real PostgreSQL locks, enrollment revocation and persisted blocks…",
    );
    const log = openSync(join(directory, "database-tests.log"), "w");
    pnpm(
      ["exec", "vitest", "run", "apps/api/test/live-classroom.e2e.spec.ts"],
      { stdio: ["ignore", log, log], timeout: 240_000 },
    );
  }

  // Import after the environment is replaced: no local .env or deployment secrets.
  process.env = { ...env };
  const { PrismaService } = apiRequire(
    join(root, "apps/api/dist/database/prisma/prisma.service.js"),
  );
  const { hash } = apiRequire("argon2");
  const prisma = new PrismaService();
  await prisma.$connect();
  let data;
  try {
    const password = randomBytes(18).toString("hex") + "A1!";
    const passwordHash = await hash(password);
    const accounts = {};
    for (const role of ["ADMIN", "MENTOR", "STUDENT"]) {
      const user = await prisma.user.create({
        data: {
          email: `${role.toLowerCase()}@classroom.local.test`,
          fullName: `${role} إترا التجريبي`,
          role,
          status: "ACTIVE",
          // One account with a platform photo, one without: the room must show
          // the photo for the first and a coloured initial for the others.
          ...(role === "STUDENT" ? { avatarUrl: "/mentors/hadeel-alhazmi.webp" } : {}),
          passwordHash,
          emailVerifiedAt: new Date(),
          loginOtpExemptAt: new Date(),
          wallet: { create: {} },
        },
      });
      accounts[role] = {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
      };
    }
    const course = await prisma.course.create({
      data: {
        title: "معسكر الفصل الخاص المحلي",
        slug: `private-classroom-${suffix}`,
        mentorId: accounts.MENTOR.id,
        createdById: accounts.ADMIN.id,
        status: "PUBLISHED",
        isFree: true,
        startsAt: new Date(Date.now() - 60_000),
        endsAt: new Date(Date.now() + 7_200_000),
      },
    });
    await prisma.enrollment.create({
      data: { studentId: accounts.STUDENT.id, courseId: course.id },
    });
    const session = await prisma.liveSession.create({
      data: {
        title: "فصل إترا الحقيقي الخاص",
        courseId: course.id,
        mentorId: accounts.MENTOR.id,
        kind: "GROUP",
        capacity: 20,
        startAt: new Date(Date.now() - 60_000),
        endAt: new Date(Date.now() + 7_200_000),
        participants: { create: { studentId: accounts.STUDENT.id } },
      },
    });
    env.LIVE_CLASSROOM_TEST_USER_IDS = Object.values(accounts)
      .map((user) => user.id)
      .join(",");
    data = {
      baseURL: env.WEB_ORIGIN,
      courseId: course.id,
      sessionId: session.id,
      accounts,
      password,
    };
    env.LIVE_CLASSROOM_PRIVATE_DATA = join(directory, "accounts.json");
    env.LIVE_CLASSROOM_PRIVATE_OUTPUT = join(directory, "browser-results");
    writeFileSync(
      env.LIVE_CLASSROOM_PRIVATE_DATA,
      JSON.stringify(data, null, 2),
      { mode: 0o600 },
    );
  } finally {
    await prisma.$disconnect();
  }

  const log = openSync(join(directory, "api.log"), "w");
  api = spawn(process.execPath, [join(root, "apps/api/dist/main.js")], {
    cwd: directory,
    env,
    stdio: ["ignore", log, log],
    windowsHide: true,
  });
  await until(
    async () =>
      api.exitCode === null &&
      (await fetch(`${env.API_PUBLIC_URL}/health/ready`)).ok,
    "ETRA API",
  );
  console.log(
    `Actual ETRA classroom ready: ${data.baseURL}/mentor/classroom/${data.sessionId}`,
  );
  console.log(
    `Local test accounts and generated password: ${env.LIVE_CLASSROOM_PRIVATE_DATA}`,
  );
  console.log(
    "All published services use loopback; media relay stays inside this disposable Docker network. The VPS is not contacted.",
  );
  if (runTests) {
    // No mocked APIs or synthetic JWTs: browser tests log in through the real API.
    const log = openSync(join(directory, "browser.log"), "w");
    const stopSampler = startSampler(join(directory, "browser-resources.jsonl"), [livekitContainer, databaseContainer]);
    try {
      pnpm(
        [
          "exec",
          "playwright",
          "test",
          "--config",
          "playwright.live-classroom.config.ts",
        ],
        { stdio: ["ignore", log, log], timeout: 600_000 },
      );
    } finally {
      stopSampler();
    }
    console.log(
      `Real classroom browser checks passed. Report: ${join(directory, "browser.log")}`,
    );
  }
  if (runLoad) {
    // Official LiveKit load tester inside the same disposable network. Measures this
    // local container on this machine; it is not evidence of production VPS capacity.
    const scenarios = [
      { name: "1pub-10sub", publishers: 1, subscribers: 10 },
      { name: "1pub-20sub", publishers: 1, subscribers: 20 },
      { name: "2pub-20sub", publishers: 2, subscribers: 20 },
    ];
    for (const scenario of scenarios) {
      console.log(`Load scenario ${scenario.name}…`);
      const stop = startSampler(join(directory, `load-${scenario.name}-resources.jsonl`), [livekitContainer]);
      // Async spawn: a synchronous child would block the event loop and starve the sampler.
      const result = await runAsync(
        "docker",
        [
          "run", "--rm", "--network", networkName,
          "-e", "LIVEKIT_API_KEY", "-e", "LIVEKIT_API_SECRET",
          "livekit/livekit-cli@sha256:cb460d18fb001c81fb3b6c9bf8fee487e64fb64124f3495086823ac5cd0b7a81", "load-test",
          "--url", `ws://${livekitContainer}:${env.LIVEKIT_URL.split(":").pop()}`,
          "--room", `etra-loadtest-${scenario.name}`,
          "--video-publishers", String(scenario.publishers),
          "--subscribers", String(scenario.subscribers),
          "--video-resolution", "high",
          "--duration", "40s",
        ],
        180_000,
      );
      stop();
      const output = ((result.stdout ?? "") + (result.stderr ?? ""))
        .replaceAll(env.LIVEKIT_API_SECRET, "[redacted]")
        .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[redacted-jwt]");
      writeFileSync(join(directory, `load-${scenario.name}.log`), output);
      console.log(`  exit ${result.status}; log: ${join(directory, `load-${scenario.name}.log`)}`);
    }
  }
  if (!runTests && !runLoad) {
    console.log("Press Ctrl+C to stop and remove only this run’s containers.");
    await new Promise((accept) => api.once("exit", accept));
  }
} catch (error) {
  // Child-process errors can embed the environment; emit only a generic location.
  console.error(
    `Private classroom run failed. Check local logs in ${directory}.`,
  );
  if (error instanceof Error && !("spawnargs" in error) && !("output" in error))
    console.error(error.message);
  process.exitCode = 1;
} finally {
  await cleanup();
}
