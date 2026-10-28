import assert from "node:assert/strict";
const base =
  process.env.GUIDANCE_LAB_QA_BASE_URL ?? "http://127.0.0.1:4000/api";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname))
  throw new Error(
    "Local QA only. This script assigns mentors, publishes and reviews disposable test labs.",
  );
const password = process.env.GUIDANCE_LAB_QA_PASSWORD,
  mentorId = process.env.GUIDANCE_LAB_QA_MENTOR_ID;
const emails = [
  "ADMIN",
  "MENTOR",
  "OTHER_MENTOR",
  "STUDENT",
  "OTHER_STUDENT",
].map((k) => process.env[`GUIDANCE_LAB_QA_${k}_EMAIL`]);
if (!password || !mentorId || emails.some((e) => !e))
  throw new Error(
    "Set QA password, mentor ID and five account emails (see GUIDANCE_LABS.md).",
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
const [admin, mentor, otherMentor, student, otherStudent] = await Promise.all(
  emails.map(
    async (email) =>
      (await call("POST", "/auth/login", { email, password }, undefined, 200))
        .accessToken,
  ),
);
const root = "/guidance-labs",
  studio = root + "/studio";
await call("GET", root + "/catalog", undefined, undefined, 401);
await call("GET", studio + "/access", undefined, student, 403);
const options = await call(
  "GET",
  studio + "/assignment-options",
  undefined,
  admin,
);
const tracks = options.tracks.filter(
  (t) =>
    t.title.startsWith("إرشاد") &&
    options.assignments.every(
      (a) => a.trackId !== t.id || a.mentorId === mentorId,
    ),
);
const designated = process.env.GUIDANCE_LAB_QA_TRACK_IDS?.split(",");
const localTracks = designated
  ? options.tracks.filter((t) => designated.includes(t.id))
  : tracks.filter((t) => t.id.startsWith("d39bcb10-7890-4f68-8833-"));
assert.equal(
  localTracks.length,
  6,
  "Specify six dedicated local tracks, one for each non-network family.",
);
for (const t of localTracks) {
  await call("PUT", `${studio}/tracks/${t.id}/assignment`, { mentorId }, admin);
  await call(
    "GET",
    `${studio}/tracks/${t.id}/labs`,
    undefined,
    otherMentor,
    403,
  );
}
const templates = await call("GET", studio + "/templates", undefined, mentor);
assert.ok(templates.length >= 22);
for (const [i, t] of templates.entries()) {
  const track = localTracks.find((p) => p.family === t.definition.family);
  assert.ok(track);
  let row = await call(
    "POST",
    `${studio}/tracks/${track.id}/labs`,
    { ...t.definition, title: `QA · ${t.definition.title}` },
    mentor,
  );
  const labPath = `${studio}/labs/${row.id}`;
  if (t.definition.kind === "web" && t.definition.framework === "svelte") {
    const readiness = await call(
      "POST",
      labPath + "/readiness",
      { revision: row.revision },
      mentor,
    );
    assert.equal(readiness.valid, false);
    await call(
      "POST",
      labPath + "/publish",
      { revision: row.revision },
      mentor,
      400,
    );
    console.log(
      "Svelte: retained draft/history, disabled runtime and server publish gate PASS",
    );
    continue;
  }
  await call("GET", labPath, undefined, otherMentor, 403);
  const readiness = await call(
    "POST",
    labPath + "/readiness",
    { revision: row.revision },
    mentor,
  );
  assert.equal(readiness.valid, true);
  row = await call(
    "POST",
    labPath + "/publish",
    { revision: row.revision },
    mentor,
  );
  await call("POST", root + "/attempts", { labId: row.id }, otherStudent, 403);
  let a = await call("POST", root + "/attempts", { labId: row.id }, student);
  assert.deepEqual(
    a.payload.files.map((f) => f.name).sort(),
    t.definition.starterFiles.map((f) => f.name).sort(),
    "Public data/styles must not disappear from executable attempts",
  );
  const aPath = root + "/attempts/" + a.id;
  assert.equal("solution" in a.definition, false);
  assert.equal("solutionFiles" in a.definition, false);
  assert.equal(a.score, null);
  await call("GET", aPath, undefined, otherStudent, 404);
  await call(
    "PUT",
    aPath,
    { revision: a.revision, payload: { ...a.payload, score: 100 } },
    student,
    400,
  );
  const payload = {
    ...a.payload,
    files: a.payload.files.some((f) =>
      t.definition.submission.extensions.some((ext) =>
        f.name.endsWith("." + ext),
      ),
    )
      ? a.payload.files
      : [
          ...a.payload.files,
          {
            name: "qa-report." + t.definition.submission.extensions[0],
            content:
              "QA source/report fixture only; not a completed student solution.",
          },
        ],
    notes:
      "شرح تجربة QA المحلية: هذه ملفات تدريب اصطناعية لا نتائج طالب حقيقي.",
    ...(t.definition.kind === "design"
      ? { links: ["https://www.figma.com/design/QA123/test"] }
      : {}),
  };
  if (i === 6)
    payload.files = [
      {
        name: "qa-source.py",
        content: "# textual parser size test\n" + "#".repeat(110000),
      },
    ];
  a = await call("PUT", aPath, { revision: a.revision, payload }, student);
  await call("PUT", aPath, { revision: a.revision - 1, payload }, student, 409);
  if (i === 0) {
    const next = {
      ...t.definition,
      title: "QA · نسخة جديدة لا تغيّر المحاولة السابقة",
    };
    row = await call(
      "PUT",
      labPath,
      { revision: row.revision, definition: next },
      mentor,
    );
    row = await call(
      "POST",
      labPath + "/publish",
      { revision: row.revision },
      mentor,
    );
    assert.equal(row.version, 2);
    a = await call("GET", aPath, undefined, student);
    assert.equal(a.labVersion, 1);
    assert.ok(a.definition.title.startsWith("QA · تصنيف"));
  }
  await call(
    "POST",
    aPath + "/submit",
    { revision: a.revision, passed: true },
    student,
    400,
  );
  a = await call("POST", aPath + "/submit", { revision: a.revision }, student);
  assert.equal(a.status, "submitted");
  assert.equal(a.score, null);
  assert.equal(a.artifactHash.length, 64);
  await call("PUT", aPath, { revision: a.revision, payload }, student, 409);
  const detail = await call(
    "GET",
    studio + "/reviews/" + a.id,
    undefined,
    mentor,
  );
  assert.equal(detail.integrity, true);
  assert.ok(detail.solution);
  await call(
    "POST",
    studio + "/reviews/" + a.id,
    { revision: a.revision, score: 100 },
    student,
    403,
  );
  const review = {
    revision: a.revision,
    verdict: i === 0 ? "changes_requested" : "reviewed",
    feedback: "مراجعة حساب الاختبار المحلي؛ لا يمثل تقييم طالب إنتاج.",
    criteria: a.definition.rubric.map((c) => ({
      id: c.id,
      points: c.weight,
      comment: "QA",
    })),
  };
  await call(
    "POST",
    studio + "/reviews/" + a.id,
    { ...review, score: 100 },
    mentor,
    400,
  );
  const reviewed = await call(
    "POST",
    studio + "/reviews/" + a.id,
    review,
    mentor,
  );
  assert.equal(reviewed.score, 100);
  assert.equal(reviewed.passed, i !== 0);
  assert.equal(
    (await call("GET", aPath, undefined, student)).status,
    review.verdict,
  );
  await call("POST", studio + "/reviews/" + a.id, review, mentor, 409);
  if (i === 0) {
    const corrected = await call("POST", aPath + "/revise", {}, student);
    assert.equal(corrected.labVersion, 1);
    assert.equal(corrected.revision, 0);
    assert.equal(corrected.score, null);
    assert.equal(corrected.definition.title, a.definition.title);
    await call(
      "POST",
      root + "/attempts/" + corrected.id + "/submit",
      { revision: 0 },
      student,
    );
  }
  if (i === 1) {
    row = await call(
      "POST",
      labPath + "/unpublish",
      { revision: row.revision },
      mentor,
    );
    await call("POST", root + "/attempts", { labId: row.id }, student, 404);
    assert.equal((await call("GET", aPath, undefined, student)).score, 100);
    row = await call(
      "POST",
      labPath + "/publish",
      { revision: row.revision },
      mentor,
    );
  }
  console.log(
    `${t.definition.family}/${t.definition.kind}: template, publish, enrollment, immutable snapshot, ownership, manual server grading PASS`,
  );
}
const catalog = await call("GET", root + "/catalog", undefined, student);
assert.ok(catalog.labs.length >= 10);
assert.ok(!JSON.stringify(catalog).includes('"solution":'));
assert.ok(
  !(await call("GET", root + "/catalog", undefined, otherStudent)).labs.some(
    (l) => localTracks.some((t) => t.id === l.trackId),
  ),
);
const first = localTracks[0];
await call(
  "PUT",
  `${studio}/tracks/${first.id}/assignment`,
  { mentorId: null },
  admin,
);
await call(
  "GET",
  `${studio}/tracks/${first.id}/reviews`,
  undefined,
  mentor,
  403,
);
await call(
  "PUT",
  `${studio}/tracks/${first.id}/assignment`,
  { mentorId },
  admin,
);
console.log(
  "Guidance labs native LMS QA PASS. No notebook output/client grade grants progress; manual review is the grade authority.",
);
