import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const {
  blueprintOf,
  initialState,
} = require("../packages/network-core/dist/index.js");
const base = process.env.NETWORK_LAB_QA_BASE_URL ?? "http://127.0.0.1:4000/api";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname))
  throw new Error(
    "Local QA only: this script changes assignments and publishes a test lab.",
  );
const password = process.env.NETWORK_LAB_QA_PASSWORD;
const track = process.env.NETWORK_LAB_QA_TRACK_ID;
const mentorId = process.env.NETWORK_LAB_QA_MENTOR_ID;
const emails = [
  "ADMIN",
  "MENTOR",
  "OTHER_MENTOR",
  "STUDENT",
  "OTHER_STUDENT",
].map((k) => process.env[`NETWORK_LAB_QA_${k}_EMAIL`]);
if (!password || !track || !mentorId || emails.some((e) => !e))
  throw new Error(
    "Set local QA password, track ID, mentor ID and all five role account emails; see NETWORK_LAB_STUDIO.md.",
  );
async function call(
  method,
  path,
  body,
  token,
  status = method === "POST" ? 201 : 200,
) {
  const r = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = await r.json();
  assert.equal(
    r.status,
    status,
    `${method} ${path}: ${JSON.stringify(json.error ?? json)}`,
  );
  return json.data;
}
const tokens = await Promise.all(
  emails.map(
    async (email) =>
      (await call("POST", "/auth/login", { email, password }, undefined, 200))
        .accessToken,
  ),
);
assert.ok(
  tokens.every(Boolean),
  "Local accounts must be active and have completed OTP or a test-only exemption.",
);
const [admin, mentor, otherMentor, student, otherStudent] = tokens;
const studio = "/network-labs/studio",
  trackRoute = `${studio}/tracks/${track}`;
await call("PUT", `${trackRoute}/assignment`, { mentorId: null }, admin);
assert.equal(
  (await call("GET", `${studio}/access`, undefined, mentor)).allowed,
  false,
);
await call("GET", `${trackRoute}/labs`, undefined, mentor, 403);
await call("GET", `${studio}/access`, undefined, student, 403);
await call("PUT", `${trackRoute}/assignment`, { mentorId }, mentor, 403);
await call("PUT", `${trackRoute}/assignment`, { mentorId }, admin);
assert.equal(
  (await call("GET", `${studio}/access`, undefined, mentor)).allowed,
  true,
);
await call("GET", `${trackRoute}/library`, undefined, otherMentor, 403);
const macro = {
  id: "restore",
  title: "استعادة المنفذ وحفظه",
  description: "عمليات إعداد حقيقية",
  syntax: "restore-port {interface}",
  modes: ["privileged"],
  devices: ["switch"],
  expansion: [
    "configure terminal",
    "interface {interface}",
    "no shutdown",
    "end",
    "write memory",
  ],
};
let library = await call("GET", `${trackRoute}/library`, undefined, mentor);
library = await call(
  "PUT",
  `${trackRoute}/library`,
  { revision: library.revision, commands: [macro] },
  mentor,
);
await call(
  "PUT",
  `${trackRoute}/library`,
  {
    revision: library.revision,
    commands: [{ ...macro, expansion: ["eval(code)"] }],
  },
  mentor,
  400,
);
const state = initialState("shutdown");
const definition = {
  title: "مختبر المرشد — تحقق محلي",
  description: "استعد الاتصال واحفظ الإعدادات.",
  difficulty: "أساسي",
  minutes: 15,
  objectives: ["استعادة الاتصال"],
  hints: ["افحص المنافذ"],
  devices: blueprintOf(state),
  links: state.links,
  goals: [
    {
      id: "portup",
      kind: "portUp",
      label: "تفعيل المنفذ",
      deviceId: "sw1",
      port: "GigabitEthernet0/2",
      expected: true,
    },
    {
      id: "ping",
      kind: "connectivity",
      label: "وصول الحاسبين",
      deviceId: "pc1",
      targetDeviceId: "pc2",
      expected: true,
    },
    { id: "saved", kind: "saved", label: "حفظ الإعدادات", deviceId: "sw1" },
  ],
  commands: [macro],
  solution: [
    { deviceId: "sw1", command: "enable" },
    { deviceId: "sw1", command: "restore-port gi0/2" },
  ],
};
let row = await call("POST", `${trackRoute}/labs`, definition, mentor);
const labRoute = `${studio}/labs/${row.id}`,
  scenarioId = `lab:${row.id}`;
await call("GET", labRoute, undefined, otherMentor, 403);
await call(
  "POST",
  `${labRoute}/publish`,
  { revision: row.revision, score: 100 },
  mentor,
  400,
);
const test = await call(
  "POST",
  `${labRoute}/test`,
  { revision: row.revision },
  mentor,
);
assert.equal(test.valid, true);
assert.equal(test.evaluation.score, 100);
assert.ok(test.baseline.score < 100);
row = await call(
  "PUT",
  labRoute,
  { revision: row.revision, definition },
  mentor,
);
await call(
  "PUT",
  labRoute,
  { revision: row.revision - 1, definition },
  mentor,
  409,
);
let preview = await call(
  "POST",
  `${labRoute}/preview`,
  { revision: row.revision },
  mentor,
);
await call(
  "GET",
  `/network-labs/attempts/${preview.id}`,
  undefined,
  student,
  404,
);
await call(
  "GET",
  `${studio}/previews/${preview.id}`,
  undefined,
  otherMentor,
  404,
);
async function solve(a, route, token) {
  for (const command of ["enable", "restore-port gi0/2"]) {
    const out = await call(
      "POST",
      `${route}/commands`,
      { deviceId: "sw1", command, revision: a.revision },
      token,
    );
    assert.equal(out.result.ok, true);
    a = out.attempt;
  }
  a = await call("POST", `${route}/submit`, { revision: a.revision }, token);
  assert.equal(a.evaluation.score, 100);
  return a;
}
preview = await solve(preview, `${studio}/previews/${preview.id}`, mentor);
assert.ok(
  !(await call("GET", "/network-labs/attempts", undefined, student)).some(
    (a) => a.id === preview.id,
  ),
);
row = await call(
  "POST",
  `${labRoute}/publish`,
  { revision: row.revision },
  mentor,
);
assert.equal(row.version, 1);
const catalog = await call(
  "GET",
  "/network-labs/scenarios",
  undefined,
  student,
);
assert.ok(catalog.some((s) => s.id === scenarioId));
assert.ok(!JSON.stringify(catalog).includes('"solution"'));
assert.ok(
  !(await call("GET", "/network-labs/scenarios", undefined, otherStudent)).some(
    (s) => s.id === scenarioId,
  ),
);
await call("POST", "/network-labs/attempts", { scenarioId }, otherStudent, 403);
let a = await call("POST", "/network-labs/attempts", { scenarioId }, student);
const route = `/network-labs/attempts/${a.id}`;
assert.equal(a.scenario.title, definition.title);
assert.equal("definition" in a, false);
const newDefinition = structuredClone(definition);
newDefinition.title = "مختبر المرشد — النسخة التالية";
newDefinition.devices.find((d) => d.id === "pc1").ports[0].ip = "192.168.10.11";
row = await call(
  "PUT",
  labRoute,
  { revision: row.revision, definition: newDefinition },
  mentor,
);
row = await call(
  "POST",
  `${labRoute}/publish`,
  { revision: row.revision },
  mentor,
);
assert.equal(row.version, 2);
a = await call("POST", `${route}/reset`, { revision: a.revision }, student);
assert.equal(a.scenario.title, definition.title);
assert.equal(a.state.devices.pc1.ports.Ethernet0.ip, "192.168.10.10");
await call(
  "POST",
  `${route}/submit`,
  { revision: a.revision, score: 100 },
  student,
  400,
);
a = await solve(a, route, student);
assert.equal(
  (await call("GET", `${route}/verify`, undefined, student)).verified,
  true,
);
row = await call(
  "POST",
  `${labRoute}/unpublish`,
  { revision: row.revision },
  mentor,
);
await call("POST", "/network-labs/attempts", { scenarioId }, student, 404);
assert.equal(
  (await call("GET", route, undefined, student)).evaluation.score,
  100,
);
await call("PUT", `${trackRoute}/assignment`, { mentorId: null }, admin);
await call("GET", labRoute, undefined, mentor, 403);
await call("GET", `${studio}/previews/${preview.id}`, undefined, mentor, 403);
await call("PUT", `${trackRoute}/assignment`, { mentorId }, admin);
row = await call(
  "POST",
  `${labRoute}/publish`,
  { revision: row.revision },
  mentor,
);
assert.ok(
  (await call("GET", `${trackRoute}/audit`, undefined, mentor)).some(
    (e) => e.action === "lab.published",
  ),
);
console.log(
  "Studio QA PASS: assignment/revocation, role + track scope, reference macro, topology/goals, test + publish, stale revisions, private preview, student entitlement, immutable v1 reset/grade/replay, unpublish history. Published lab:",
  row.id,
);
