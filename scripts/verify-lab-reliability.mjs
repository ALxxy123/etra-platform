import assert from "node:assert/strict";
const base =
  process.env.GUIDANCE_LAB_QA_BASE_URL ?? "http://127.0.0.1:4000/api";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname))
  throw Error("Local QA only");
const password = process.env.GUIDANCE_LAB_QA_PASSWORD;
if (!password)
  throw Error("Set GUIDANCE_LAB_QA_PASSWORD and dedicated QA account emails");
async function call(
  method,
  path,
  body,
  token,
  expected = method === "POST" ? 201 : 200,
) {
  const r = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const j = await r.json();
  assert.equal(
    r.status,
    expected,
    `${method} ${path}: ${JSON.stringify(j.error ?? j)}`,
  );
  return j.data;
}
const [mentor, student, other] = await Promise.all(
  ["MENTOR", "STUDENT", "OTHER_MENTOR"].map(async (role) => {
    const email = process.env[`GUIDANCE_LAB_QA_${role}_EMAIL`];
    if (!email) throw Error(`Missing ${role} QA email`);
    return (
      await call("POST", "/auth/login", { email, password }, undefined, 200)
    ).accessToken;
  }),
);
const studio = "/guidance-labs/studio",
  root = "/guidance-labs";
const access = await call("GET", studio + "/access", undefined, mentor);
const track = access.tracks.find((t) => t.family === "PROGRAMMING");
assert.ok(track);
const templates = await call("GET", studio + "/templates", undefined, mentor);
const def = templates.find(
  (t) => t.definition.kind === "code" && t.definition.runtime === "javascript",
).definition;
let lab = await call(
  "POST",
  `${studio}/tracks/${track.id}/labs`,
  { ...def, title: `QA reliability ${Date.now()}` },
  mentor,
);
lab = await call(
  "POST",
  `${studio}/labs/${lab.id}/publish`,
  { revision: lab.revision },
  mentor,
);
const parallel = await Promise.all(
  Array.from({ length: 4 }, () =>
    call("POST", root + "/attempts", { labId: lab.id }, student),
  ),
);
assert.equal(new Set(parallel.map((a) => a.id)).size, 1);
let a = parallel[0];
const path = `${root}/attempts/${a.id}`;
const payload = {
  ...a.payload,
  notes: "Local reliability fixture, not a completed learning task.",
};
a = await call("PUT", path, { revision: a.revision, payload }, student);
await call("PUT", path, { revision: a.revision - 1, payload }, student, 409);
const rev = a.revision;
a = await call(
  "POST",
  path + "/archive",
  { revision: rev, archived: true },
  student,
);
assert.ok(a.archivedAt);
await call("PUT", path, { revision: a.revision, payload }, student, 409);
let history = await call(
  "GET",
  root + "/attempts?paged=1&pageSize=1&archived=archived",
  undefined,
  student,
);
assert.equal(history.items[0].id, a.id);
assert.ok(history.total >= 1);
await call(
  "POST",
  path + "/archive",
  { revision: rev, archived: false },
  student,
  409,
);
a = await call(
  "POST",
  path + "/archive",
  { revision: a.revision, archived: false },
  student,
);
assert.equal(a.archivedAt, null);
assert.deepEqual(a.payload, payload);
assert.equal(
  (await call("POST", root + "/attempts", { labId: lab.id }, student)).id,
  a.id,
);
const catalog = await call(
  "GET",
  root + "/catalog?paged=1&pageSize=1&q=" + encodeURIComponent(lab.title),
  undefined,
  student,
);
assert.equal(catalog.labs.length, 1);
assert.equal(catalog.labs[0].id, lab.id);
assert.ok(!JSON.stringify(catalog).includes('"solution":'));
await call(
  "GET",
  root + "/attempts?paged=1&pageSize=999",
  undefined,
  student,
  400,
);
a = await call("POST", path + "/submit", { revision: a.revision }, student);
assert.equal(a.score, null);
let queue = await call(
  "GET",
  studio +
    "/reviews?paged=1&pageSize=1&status=submitted&q=" +
    encodeURIComponent(lab.title),
  undefined,
  mentor,
);
assert.equal(queue.total, 1);
assert.equal(queue.items[0].id, a.id);
queue = await call(
  "GET",
  studio + "/reviews?paged=1&status=all&q=" + encodeURIComponent(lab.title),
  undefined,
  other,
);
assert.equal(queue.total, 0);
await call("GET", studio + "/reviews/" + a.id, undefined, other, 403);
const n = await call("GET", "/notifications?pageSize=50", undefined, mentor);
assert.ok(JSON.stringify(n).includes(a.id), "mentor notification link");
a = await call(
  "POST",
  studio + "/reviews/" + a.id,
  {
    revision: a.revision,
    verdict: "changes_requested",
    feedback: "QA only: complete the task and tests before real review.",
    criteria: a.definition.rubric.map((c) => ({
      id: c.id,
      points: 0,
      comment: "QA only",
    })),
  },
  mentor,
);
assert.equal(a.score, 0);
assert.equal(a.passed, false);
assert.ok(
  JSON.stringify(
    await call("GET", "/notifications?pageSize=50", undefined, student),
  ).includes(a.id),
  "student notification link",
);
lab = await call(
  "POST",
  `${studio}/labs/${lab.id}/unpublish`,
  { revision: lab.revision },
  mentor,
);
console.log(
  "PASS: native HTTP resume concurrency, version conflicts, archive/restore, paging/filtering, scoped global review queue, durable notifications, server-owned result. Local PGlite is not a substitute for PostgreSQL multi-connection CI.",
);
