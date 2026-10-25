import { describe, expect, it } from "vitest";
import {
  blueprintOf,
  labDefinitionSchema,
  referenceCommandSchema,
  stateFromDefinition,
  executeWithReference,
  testDefinition,
  evaluateDefinition,
  type LabDefinition,
  labTemplate,
} from "./authoring";
import { initialState } from "./scenarios";
import {
  newAttempt,
  commandAttempt,
  publicView,
  resetAttempt,
  submitAttempt,
  verifyAttempt,
} from "./attempt";
import { canonicalJson } from "./state";
import { createBody } from "./protocol";
export function authoredLab(): LabDefinition {
  const original = initialState("shutdown");
  return {
    title: "مختبر شبكات خاص",
    description: "استعد اتصال الحاسبين واحتفظ بإعدادات الشبكة.",
    difficulty: "أساسي",
    minutes: 15,
    objectives: ["استعادة الاتصال", "حفظ الإعدادات"],
    hints: ["افحص حالة المنافذ"],
    devices: blueprintOf(original),
    links: original.links,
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
    commands: [
      {
        id: "restore",
        title: "استعادة المنفذ وحفظه",
        description: "توسعة إلى عمليات إعداد حقيقية.",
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
      },
    ],
    solution: [
      { deviceId: "sw1", command: "enable" },
      { deviceId: "sw1", command: "restore-port gi0/2" },
    ],
  };
}
describe("Mentor-authored lab definitions", () => {
  it.each(["vlan", "trunk", "shutdown"] as const)(
    "offers an editable, solvable %s template",
    (id) => {
      const lab = labTemplate(id);
      expect(testDefinition(lab).valid).toBe(true);
      expect(testDefinition(lab).evaluation.score).toBe(100);
    },
  );
  it("validates topology and solves arbitrary labels/goals through the state engine", () => {
    const lab = labDefinitionSchema.parse(authoredLab());
    const test = testDefinition(lab);
    expect(test.valid).toBe(true);
    expect(test.baseline.passed).toBe(false);
    expect(test.evaluation.score).toBe(100);
  });
  it("rejects reused ports, missing endpoints, invalid IPs and injected code/grade fields", () => {
    const base = authoredLab();
    const duplicated = structuredClone(base);
    duplicated.links.push({ ...duplicated.links[0], id: "second" });
    expect(labDefinitionSchema.safeParse(duplicated).success).toBe(false);
    const missing = structuredClone(base);
    missing.links[0].b.port = "Missing";
    expect(labDefinitionSchema.safeParse(missing).success).toBe(false);
    const bad = structuredClone(base);
    bad.devices.find((d) => d.kind === "pc")!.ports[0].ip = "999.1.1.1";
    expect(labDefinitionSchema.safeParse(bad).success).toBe(false);
    expect(labDefinitionSchema.safeParse({ ...base, score: 100 }).success).toBe(
      false,
    );
    expect(
      referenceCommandSchema.safeParse({
        ...base.commands[0],
        expansion: ["process.exit()"],
      }).success,
    ).toBe(false);
  });
  it("prevents built-in command overrides and expansion variables absent from the syntax", () => {
    const command = authoredLab().commands[0];
    for (const syntax of ["description {name}", "ipconfig", "shut"])
      expect(
        referenceCommandSchema.safeParse({ ...command, syntax }).success,
      ).toBe(false);
    expect(
      referenceCommandSchema.safeParse({
        ...command,
        syntax: "show {interface}",
      }).success,
    ).toBe(false);
    expect(
      referenceCommandSchema.safeParse({
        ...command,
        expansion: ["vlan {vlan}"],
      }).success,
    ).toBe(false);
  });
  it("cancels an entire macro on failure, preserving state and CLI mode", () => {
    const lab = authoredLab(),
      state = stateFromDefinition(lab),
      session = { mode: "privileged" as const };
    const before = canonicalJson(state);
    const out = executeWithReference(
      state,
      "sw1",
      session,
      "restore-port gi0/15",
      lab.commands,
    );
    expect(out.ok).toBe(false);
    expect(canonicalJson(state)).toBe(before);
    expect(session.mode).toBe("privileged");
    expect(
      executeWithReference(
        state,
        "sw1",
        { mode: "user" },
        "restore-port gi0/2",
        lab.commands,
      ).ok,
    ).toBe(false);
  });
  it("excludes teacher solution/goals from the public view and pins reset/verification to the start snapshot", () => {
    const lab = authoredLab(),
      a = newAttempt(
        "id",
        "owner",
        "lab:c89f5c50-d30d-46f2-8624-a43d3a6b6177",
        lab,
      );
    lab.title = "تعديل جديد";
    lab.commands[0].expansion = ["shutdown"];
    lab.devices.find((d) => d.id === "sw1")!.ports[1].adminUp = true;
    expect(publicView(a).scenario?.title).toBe("مختبر شبكات خاص");
    expect("definition" in publicView(a)).toBe(false);
    commandAttempt(a, "sw1", "enable", 0);
    commandAttempt(a, "sw1", "restore-port gi0/2", 1);
    expect(evaluateDefinition(a.definition!, a.state).passed).toBe(true);
    resetAttempt(a, 2);
    expect(a.state.devices.sw1.ports["GigabitEthernet0/2"].adminUp).toBe(false);
    commandAttempt(a, "sw1", "enable", 3);
    commandAttempt(a, "sw1", "restore-port gi0/2", 4);
    submitAttempt(a, 5);
    expect(verifyAttempt(JSON.parse(canonicalJson(a))).verified).toBe(true);
    expect(a.evaluation?.score).toBe(100);
  });
  it("does not allow publishing solved baselines or unsolvable reference solutions", () => {
    const lab = authoredLab();
    lab.solution = [];
    expect(testDefinition(lab).valid).toBe(false);
    lab.devices.find((d) => d.id === "sw1")!.ports[1].adminUp = true;
    expect(testDefinition(lab).valid).toBe(false);
  });
  it("accepts custom IDs only at the official server boundary, never the local demo API", () => {
    const body = { scenarioId: "lab:c89f5c50-d30d-46f2-8624-a43d3a6b6177" };
    expect(() => createBody(body)).toThrow();
    expect(createBody(body, true).scenarioId).toBe(body.scenarioId);
    expect(() =>
      createBody({ scenarioId: "lab:" + "-".repeat(36) }, true),
    ).toThrow();
  });
});
