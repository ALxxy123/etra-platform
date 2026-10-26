import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createLocalServer } from "./server";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const open: (() => void)[] = [];
afterEach(() => {
  open.splice(0).forEach((close) => close());
});
async function setup(database?: string) {
  const server = createLocalServer(database);
  open.push(server.close);
  const token = (await request(server.app).post("/api/local/session").send({}))
    .body.token as string;
  return { ...server, token, auth: { Authorization: `Bearer ${token}` } };
}
describe("Local HTTP server integrity", () => {
  it("requires authentication, rejects client grades/state/user IDs and blocks foreign origins", async () => {
    const { app, auth } = await setup();
    expect((await request(app).get("/api/network-labs/scenarios")).status).toBe(
      401,
    );
    for (const extra of [
      { score: 100 },
      { state: {} },
      { userId: "another" },
      { passed: true },
    ]) {
      expect(
        (
          await request(app)
            .post("/api/network-labs/attempts")
            .set(auth)
            .send({ scenarioId: "vlan", ...extra })
        ).status,
      ).toBe(400);
    }
    expect(
      (
        await request(app)
          .post("/api/local/session")
          .set("Origin", "https://evil.test")
          .send({})
      ).status,
    ).toBe(403);
  });
  it("ownership, stale revisions, server scoring, immutable submission and audit survive restart", async () => {
    const temp = mkdtempSync(join(tmpdir(), "etra-lab-test-"));
    try {
      const database = join(temp, "test.sqlite");
      const { app, auth } = await setup(database);
      const a = (
        await request(app)
          .post("/api/network-labs/attempts")
          .set(auth)
          .send({ scenarioId: "shutdown" })
      ).body.data;
      const second = (await request(app).post("/api/local/session").send({}))
        .body.token;
      expect(
        (
          await request(app)
            .get(`/api/network-labs/attempts/${a.id}`)
            .set("Authorization", `Bearer ${second}`)
        ).status,
      ).toBe(404);
      const command = (c: string, revision: number) =>
        request(app)
          .post(`/api/network-labs/attempts/${a.id}/commands`)
          .set(auth)
          .send({ deviceId: "sw1", command: c, revision });
      for (const [revision, c] of [
        "enable",
        "conf t",
        "int gi0/2",
        "no shutdown",
        "end",
        "write memory",
      ].entries())
        expect((await command(c, revision)).status).toBe(200);
      expect((await command("show interfaces", 0)).status).toBe(409);
      expect(
        (
          await request(app)
            .post(`/api/network-labs/attempts/${a.id}/submit`)
            .set(auth)
            .send({ revision: 6, score: 100 })
        ).status,
      ).toBe(400);
      const submitted = await request(app)
        .post(`/api/network-labs/attempts/${a.id}/submit`)
        .set(auth)
        .send({ revision: 6 });
      expect(submitted.body.data.evaluation.passed).toBe(true);
      expect(submitted.body.data.evaluation.score).toBe(100);
      expect((await command("reload", 7)).status).toBe(409);
      const events = (
        await request(app)
          .get(`/api/network-labs/attempts/${a.id}/events`)
          .set(auth)
      ).body.data;
      expect(events.at(-1).type).toBe("submit");
      open.pop()!();
      const restarted = createLocalServer(database);
      open.push(restarted.close);
      expect(
        (
          await request(restarted.app)
            .get(`/api/network-labs/attempts/${a.id}`)
            .set(auth)
        ).body.data.evaluation.score,
      ).toBe(100);
    } finally {
      open.splice(0).forEach((close) => close());
      rmSync(temp, { recursive: true, force: true });
    }
  });
  it("does not award success on unsolved submissions and rejects control sequences/oversized commands", async () => {
    const { app, auth } = await setup();
    const a = (
      await request(app)
        .post("/api/network-labs/attempts")
        .set(auth)
        .send({ scenarioId: "trunk" })
    ).body.data;
    for (const command of ["\u001b[31m", "a".repeat(257)])
      expect(
        (
          await request(app)
            .post(`/api/network-labs/attempts/${a.id}/commands`)
            .set(auth)
            .send({ deviceId: "sw1", command, revision: 0 })
        ).status,
      ).toBe(400);
    const result = (
      await request(app)
        .post(`/api/network-labs/attempts/${a.id}/submit`)
        .set(auth)
        .send({ revision: 0 })
    ).body.data;
    expect(result.evaluation.passed).toBe(false);
    expect(result.evaluation.score).toBeLessThan(100);
  });
});
