import assert from "node:assert/strict";
const base = process.env.NETWORK_LAB_QA_BASE_URL ?? "http://127.0.0.1:4000/api";
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(base).hostname))
  throw new Error(
    "This verification writes disposable test attempts and is restricted to localhost.",
  );
const password = process.env.NETWORK_LAB_QA_PASSWORD;
const email = process.env.NETWORK_LAB_QA_EMAIL;
const otherEmail = process.env.NETWORK_LAB_QA_OTHER_EMAIL;
if (!email || !otherEmail || !password)
  throw new Error(
    "Set NETWORK_LAB_QA_EMAIL, NETWORK_LAB_QA_OTHER_EMAIL and NETWORK_LAB_QA_PASSWORD for two existing local STUDENT test accounts.",
  );
async function call(method, path, body, token, expected = 200) {
  const response = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = await response.json();
  assert.equal(
    response.status,
    expected,
    `${method} ${path}: ${JSON.stringify(json.error ?? json)}`,
  );
  return json.data;
}
const login = async (email) =>
  (await call("POST", "/auth/login", { email, password })).accessToken;
await call("GET", "/network-labs/scenarios", undefined, undefined, 401);
const token = await login(email),
  other = await login(otherEmail);
assert.ok(
  token && other,
  "Both accounts must have completed OTP or have a local test-only exemption.",
);
await call(
  "GET",
  "/network-labs/scenarios",
  undefined,
  token.slice(0, -4) + "fake",
  401,
);
const scenarios = await call(
  "GET",
  "/network-labs/scenarios",
  undefined,
  token,
);
assert.ok(
  ["vlan", "trunk", "shutdown"].every((id) =>
    scenarios.some((s) => s.id === id),
  ),
);
const concurrent = await call(
  "POST",
  "/network-labs/attempts",
  { scenarioId: "shutdown" },
  token,
  201,
);
const concurrentResponses = await Promise.all(
  ["enable", "show interfaces"].map((command) =>
    fetch(`${base}/network-labs/attempts/${concurrent.id}/commands`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ deviceId: "sw1", command, revision: 0 }),
    }),
  ),
);
assert.deepEqual(concurrentResponses.map((r) => r.status).sort(), [201, 409]);
await call(
  "POST",
  `/network-labs/attempts/${concurrent.id}/submit`,
  { revision: 1 },
  token,
  201,
);
console.log("Concurrent commands: one atomic commit and one 409 conflict PASS");
for (const scenarioId of ["vlan", "trunk", "shutdown"]) {
  let a = await call(
    "POST",
    "/network-labs/attempts",
    { scenarioId },
    token,
    201,
  );
  const route = `/network-labs/attempts/${a.id}`;
  await call("GET", route, undefined, other, 404);
  await call("POST", `${route}/submit`, { revision: 0 }, other, 404);
  await call(
    "POST",
    `${route}/submit`,
    { revision: 0, score: 100, passed: true },
    token,
    400,
  );
  await call(
    "POST",
    `${route}/commands`,
    { deviceId: "sw1", command: "enable", revision: 99 },
    token,
    409,
  );
  const command = async (deviceId, command) => {
    const response = await call(
      "POST",
      `${route}/commands`,
      { deviceId, command, revision: a.revision },
      token,
      201,
    );
    a = response.attempt;
    assert.ok(response.result.ok, response.result.output);
    return response.result;
  };
  const run = async (deviceId, commands) => {
    for (const c of commands) await command(deviceId, c);
  };
  if (scenarioId === "vlan")
    await run("sw1", [
      "enable",
      "conf t",
      "vlan 10",
      "name TRAINING",
      "exit",
      "vlan 20",
      "name GUEST",
      "exit",
      "int gi0/1",
      "switchport access vlan 10",
      "exit",
      "int gi0/2",
      "switchport access vlan 10",
      "exit",
      "int gi0/3",
      "switchport access vlan 20",
      "end",
      "wr mem",
    ]);
  else if (scenarioId === "trunk")
    for (const d of ["sw1", "sw2"])
      await run(d, [
        "enable",
        "conf t",
        "int gi0/4",
        "switchport mode trunk",
        "switchport trunk allowed vlan 10,20",
        "end",
        "wr mem",
      ]);
  else
    await run("sw1", [
      "enable",
      "conf t",
      "int gi0/2",
      "no shutdown",
      "end",
      "wr mem",
    ]);
  assert.ok(
    (await command("pc1", "ping 192.168.10.20")).output.includes("100 percent"),
  );
  a = await call(
    "POST",
    `${route}/submit`,
    { revision: a.revision },
    token,
    201,
  );
  assert.equal(a.evaluation.score, 100);
  assert.equal(a.evaluation.passed, true);
  await call(
    "POST",
    `${route}/commands`,
    { deviceId: "sw1", command: "reload", revision: a.revision },
    token,
    409,
  );
  const checked = await call("GET", `${route}/verify`, undefined, token);
  assert.equal(checked.verified, true);
  assert.equal(checked.evaluation.score, 100);
  const events = await call("GET", `${route}/events`, undefined, token);
  assert.equal(events.at(-1).type, "submit");
  console.log(
    `${scenarioId}: real authentication, ownership, CLI, connectivity, 100% server evaluation and audit replay PASS`,
  );
}
console.log("Network simulator native LMS verification PASS");
