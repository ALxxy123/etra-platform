import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  SCENARIOS,
  SimulationError,
  commandBody,
  createBody,
  revisionBody,
  newAttempt,
  publicView,
  commandAttempt,
  resetAttempt,
  submitAttempt,
  verifyAttempt,
  type Attempt,
} from "@etra/network-core";

/** Local-only sandbox. Production authentication/grades use the native Nest module. */
export function createLocalServer(
  database = ":memory:",
  webDirectory?: string,
): { app: express.Express; close: () => void } {
  if (database !== ":memory:")
    mkdirSync(dirname(resolve(database)), { recursive: true });
  const db = new DatabaseSync(database);
  db.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL, created TEXT NOT NULL);",
  );
  const app = express();
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "style-src": ["'self'", "'unsafe-inline'"],
          "script-src": ["'self'"],
          "connect-src": ["'self'"],
          "font-src": ["'self'", "data:"],
          "img-src": ["'self'", "data:"],
        },
      },
    }),
  );
  app.use(express.json({ limit: "4kb" }));
  app.use(
    "/api",
    rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: "draft-8",
      legacyHeaders: false,
    }),
  );
  app.use("/api", (req, res, next) => {
    const origin = req.get("origin");
    if (
      origin &&
      ![
        "http://127.0.0.1:5174",
        "http://localhost:5174",
        "http://127.0.0.1:4100",
        "http://localhost:4100",
      ].includes(origin)
    ) {
      res.status(403).json({ error: "Origin is not allowed" });
      return;
    }
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/api/health", (_req, res) =>
    res.json({ ok: true, localOnly: true }),
  );
  app.post("/api/local/session", (req, res) => {
    if (Object.keys(req.body ?? {}).length) {
      res.status(400).json({ error: "No identity fields accepted" });
      return;
    }
    const token = randomBytes(32).toString("base64url");
    const userId = randomUUID();
    db.prepare("DELETE FROM sessions WHERE expires < ?").run(Date.now());
    db.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(
      hash(token),
      userId,
      Date.now() + 8 * 3600_000,
    );
    res.json({ token });
  });
  app.use("/api/network-labs", (req, res, next) => {
    const token = req.get("authorization")?.replace(/^Bearer /, "");
    const session = token
      ? (db
          .prepare(
            "SELECT user_id FROM sessions WHERE token_hash=? AND expires>?",
          )
          .get(hash(token), Date.now()) as { user_id: string } | undefined)
      : undefined;
    if (!session) {
      res.status(401).json({ error: "جلسة غير صالحة" });
      return;
    }
    res.locals.userId = session.user_id;
    next();
  });
  app.get("/api/network-labs/scenarios", (_req, res) =>
    res.json({ success: true, data: SCENARIOS }),
  );
  app.post("/api/network-labs/attempts", (req, res) => {
    const input = createBody(req.body);
    if (input.courseId)
      throw new SimulationError(400, "ربط المعسكرات متاح عبر API المنصة فقط");
    const count = db
      .prepare("SELECT COUNT(*) AS n FROM attempts WHERE user_id=?")
      .get(res.locals.userId) as { n: number };
    if (count.n >= 100)
      throw new SimulationError(429, "بلغت الجلسة حد المحاولات");
    const a = newAttempt(randomUUID(), res.locals.userId, input.scenarioId);
    db.prepare("INSERT INTO attempts VALUES (?, ?, ?, ?, ?)").run(
      a.id,
      a.userId,
      a.revision,
      JSON.stringify(a),
      a.startedAt,
    );
    res.status(201).json({ success: true, data: publicView(a) });
  });
  app.get("/api/network-labs/attempts", (_req, res) => {
    const rows = db
      .prepare(
        "SELECT payload FROM attempts WHERE user_id=? ORDER BY created DESC LIMIT 30",
      )
      .all(res.locals.userId) as { payload: string }[];
    res.json({
      success: true,
      data: rows.map((r) => publicView(JSON.parse(r.payload) as Attempt)),
    });
  });
  const load = (id: string, owner: string) => {
    const row = db
      .prepare("SELECT payload FROM attempts WHERE id=? AND user_id=?")
      .get(id, owner) as { payload: string } | undefined;
    if (!row) throw new SimulationError(404, "المحاولة غير موجودة");
    return JSON.parse(row.payload) as Attempt;
  };
  app.get("/api/network-labs/attempts/:id", (req, res) =>
    res.json({
      success: true,
      data: publicView(load(String(req.params.id), res.locals.userId)),
    }),
  );
  app.get("/api/network-labs/attempts/:id/events", (req, res) =>
    res.json({
      success: true,
      data: load(String(req.params.id), res.locals.userId).events,
    }),
  );
  app.get("/api/network-labs/attempts/:id/verify", (req, res) =>
    res.json({
      success: true,
      data: verifyAttempt(load(String(req.params.id), res.locals.userId)),
    }),
  );
  for (const [url, kind] of [
    ["commands", "command"],
    ["reset", "reset"],
    ["submit", "submit"],
  ] as const)
    app.post(`/api/network-labs/attempts/:id/${url}`, (req, res) => {
      const input =
        kind === "command" ? commandBody(req.body) : revisionBody(req.body);
      const a = load(String(req.params.id), res.locals.userId);
      if (kind === "submit" && !verifyAttempt(a).verified)
        throw new SimulationError(409, "تعذر التحقق من سجل المحاولة");
      const previous = a.revision;
      const data =
        kind === "command"
          ? commandAttempt(
              a,
              (input as ReturnType<typeof commandBody>).deviceId,
              (input as ReturnType<typeof commandBody>).command,
              input.revision,
            )
          : kind === "reset"
            ? resetAttempt(a, input.revision)
            : submitAttempt(a, input.revision);
      const result = db
        .prepare(
          "UPDATE attempts SET revision=?, payload=? WHERE id=? AND user_id=? AND revision=?",
        )
        .run(a.revision, JSON.stringify(a), a.id, a.userId, previous);
      if (Number(result.changes) !== 1)
        throw new SimulationError(409, "تغيّرت المحاولة");
      res.json({ success: true, data });
    });
  if (webDirectory) {
    app.use(express.static(webDirectory));
    app.get("/{*path}", (_req, res) =>
      res.sendFile(resolve(webDirectory, "index.html")),
    );
  }
  app.use(
    (
      error: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const status =
        error instanceof SimulationError
          ? error.status
          : error instanceof SyntaxError
            ? 400
            : 500;
      res
        .status(status)
        .json({
          error:
            status === 500
              ? "تعذر إتمام الطلب"
              : error instanceof Error
                ? error.message
                : "طلب غير صالح",
        });
    },
  );
  return { app, close: () => db.close() };
}
function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
