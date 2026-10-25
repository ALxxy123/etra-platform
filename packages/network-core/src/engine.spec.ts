import { describe, expect, it } from "vitest";
import {
  commandAttempt,
  newAttempt,
  resetAttempt,
  submitAttempt,
  verifyAttempt,
} from "./attempt";
import { connectivity } from "./connectivity";
import { execute, prompt } from "./cli";
import { initialState, evaluate } from "./scenarios";
import { device, configOf, validHost, canonicalJson } from "./state";
import type { CliSession, NetworkState } from "./types";

function commands(state: NetworkState, id: string, lines: string[]) {
  const session: CliSession = { mode: "user" };
  return lines.map((c) => execute(state, id, session, c));
}
export function solve(id: string, state: NetworkState) {
  if (id === "vlan")
    return commands(state, "sw1", [
      "enable",
      "configure terminal",
      "vlan 10",
      "name TRAINING",
      "exit",
      "vlan 20",
      "name GUEST",
      "exit",
      "interface gi0/1",
      "switchport access vlan 10",
      "exit",
      "interface gi0/2",
      "switchport access vlan 10",
      "exit",
      "interface gi0/3",
      "switchport access vlan 20",
      "end",
      "copy running-config startup-config",
    ]);
  if (id === "trunk")
    return ["sw1", "sw2"].flatMap((d) =>
      commands(state, d, [
        "en",
        "conf t",
        "int gi0/4",
        "switchport mode trunk",
        "switchport trunk allowed vlan 10,20",
        "switchport trunk native vlan 1",
        "end",
        "wr mem",
      ]),
    );
  return commands(state, "sw1", [
    "enable",
    "configure terminal",
    "interface gi0/2",
    "no shutdown",
    "end",
    "write memory",
  ]);
}
describe("State-derived scenarios", () => {
  for (const id of ["vlan", "trunk", "shutdown"]) {
    it(`${id}: incomplete baseline, real solution, persistent saved configuration`, () => {
      const state = initialState(id);
      expect(evaluate(id, state).passed).toBe(false);
      expect(solve(id, state).every((r) => r.ok)).toBe(true);
      expect(evaluate(id, state).passed).toBe(true);
      expect(connectivity(state, "pc1", "192.168.10.20", true).success).toBe(
        true,
      );
      expect(state.devices.sw1.macTable.length).toBeGreaterThan(0);
      expect(commands(state, "sw1", ["en", "reload"])[1].ok).toBe(true);
      expect(evaluate(id, state).passed).toBe(true);
    });
  }
  it("VLAN isolation cannot be solved by shutting down the guest or changing destination IP", () => {
    const state = initialState("vlan");
    solve("vlan", state);
    state.devices.sw1.ports["GigabitEthernet0/3"].adminUp = false;
    expect(evaluate("vlan", state).passed).toBe(false);
    state.devices.sw1.ports["GigabitEthernet0/3"].adminUp = true;
    state.devices.pc2.ports.Ethernet0.ip = "192.168.10.10";
    expect(evaluate("vlan", state).passed).toBe(false);
  });
  it("missing VLAN, a broken cable, one-ended trunk and native mismatch block traffic", () => {
    const state = initialState("trunk");
    solve("trunk", state);
    state.devices.sw2.ports["GigabitEthernet0/4"].allowedVlans = [20];
    expect(connectivity(state, "pc1", "192.168.10.20").success).toBe(false);
    solve("trunk", state);
    state.devices.sw1.ports["GigabitEthernet0/4"].nativeVlan = 10;
    expect(connectivity(state, "pc1", "192.168.10.20").success).toBe(false);
    solve("trunk", state);
    delete state.devices.sw2.vlans[10];
    expect(connectivity(state, "pc1", "192.168.10.20").success).toBe(false);
    state.devices.sw2.vlans[10] = "TRAINING";
    state.links.pop();
    expect(connectivity(state, "pc1", "192.168.10.20").success).toBe(false);
  });
  it("router connected forwarding checks the return gateway and shutdown", () => {
    const a = device("a", "pc", 0, 0, 1),
      b = device("b", "pc", 0, 0, 2),
      r = device("r", "router", 0, 0, 3);
    a.ports.Ethernet0.ip = "10.0.1.10";
    a.ports.Ethernet0.mask = "255.255.255.0";
    a.gateway = "10.0.1.1";
    b.ports.Ethernet0.ip = "10.0.2.10";
    b.ports.Ethernet0.mask = "255.255.255.0";
    b.gateway = "10.0.2.1";
    r.ports["GigabitEthernet0/0"].ip = "10.0.1.1";
    r.ports["GigabitEthernet0/0"].mask = "255.255.255.0";
    r.ports["GigabitEthernet0/1"].ip = "10.0.2.1";
    r.ports["GigabitEthernet0/1"].mask = "255.255.255.0";
    const state = {
      devices: { a, b, r },
      links: [
        {
          id: "a",
          a: { device: "a", port: "Ethernet0" },
          b: { device: "r", port: "GigabitEthernet0/0" },
        },
        {
          id: "b",
          a: { device: "b", port: "Ethernet0" },
          b: { device: "r", port: "GigabitEthernet0/1" },
        },
      ],
    };
    expect(connectivity(state, "a", "10.0.2.10").success).toBe(true);
    b.gateway = "10.0.2.254";
    expect(connectivity(state, "a", "10.0.2.10").success).toBe(false);
    b.gateway = "10.0.2.1";
    r.ports["GigabitEthernet0/1"].adminUp = false;
    expect(connectivity(state, "a", "10.0.2.10").success).toBe(false);
  });
});
describe("CLI modes and invalid input", () => {
  it("mode transitions, hostname, VLAN names, do, startup, reload and prompts", () => {
    const state = initialState("shutdown"),
      s: CliSession = { mode: "user" },
      d = state.devices.sw1;
    expect(execute(state, "sw1", s, "hostname BAD").ok).toBe(false);
    for (const c of [
      "enable",
      "configure terminal",
      "hostname ETRA-SW",
      "vlan 10",
      "name Training",
    ])
      expect(execute(state, "sw1", s, c).ok).toBe(true);
    expect(prompt(d, s)).toBe("ETRA-SW(config-vlan)#");
    expect(execute(state, "sw1", s, "do show vlan brief").output).toContain(
      "Training",
    );
    expect(s.mode).toBe("vlan");
    execute(state, "sw1", s, "end");
    execute(state, "sw1", s, "reload");
    expect(d.hostname).toBe("SW1");
    expect(s.mode).toBe("user");
    expect(d.vlans[10]).toBeUndefined();
  });
  it("rejects malformed lists/IPs, control sequences, unsupported IOS and router switchport", () => {
    const state = initialState("trunk");
    const bad = commands(state, "sw1", [
      "en",
      "conf t",
      "int gi0/4",
      "switchport trunk allowed vlan 0,4095",
      "switchport trunk allowed vlan 20-10",
      "switchport access vlan 10 extra",
      "router ospf 1",
      "\u001b[31m",
    ]);
    expect(bad.slice(3).every((r) => !r.ok)).toBe(true);
    expect(state.devices.sw1.ports["GigabitEthernet0/4"].allowedVlans).toEqual([
      20,
    ]);
    expect(
      commands(state, "r1", [
        "en",
        "conf t",
        "int g0/0",
        "switchport mode trunk",
      ])[3].ok,
    ).toBe(false);
    expect(validHost("192.168.1.0", "255.255.255.0")).toBe(false);
    expect(validHost("192.168.1.10", "255.0.255.0")).toBe(false);
    expect(validHost("999.1.1.1", "255.255.255.0")).toBe(false);
  });
  it("allowed VLAN add/remove, default all, and VLAN deletion affect forwarding", () => {
    const state = initialState("trunk");
    solve("trunk", state);
    const out = commands(state, "sw1", [
      "en",
      "conf t",
      "int gi0/4",
      "switchport trunk allowed vlan remove 10",
      "switchport trunk allowed vlan add 10-12",
    ]);
    expect(out.every((r) => r.ok)).toBe(true);
    expect(state.devices.sw1.ports["GigabitEthernet0/4"].allowedVlans).toEqual([
      10, 11, 12, 20,
    ]);
    expect(connectivity(state, "pc1", "192.168.10.20").success).toBe(true);
  });
});
describe("Attempt integrity", () => {
  it("replays command/reset histories and detects fabricated grades, missing events and changed state", () => {
    const a = newAttempt("id", "owner", "shutdown");
    commandAttempt(a, "sw1", "enable", 0);
    resetAttempt(a, 1);
    for (const c of [
      "enable",
      "conf t",
      "int gi0/2",
      "no shutdown",
      "end",
      "wr mem",
    ])
      commandAttempt(a, "sw1", c, a.revision);
    expect(verifyAttempt(a).verified).toBe(true);
    submitAttempt(a, a.revision);
    expect(verifyAttempt(a).evaluation?.score).toBe(100);
    const jsonb = JSON.parse(canonicalJson(a));
    expect(verifyAttempt(jsonb).verified).toBe(true);
    expect(evaluate("shutdown", jsonb.state).passed).toBe(true);
    const forged = structuredClone(a);
    forged.evaluation!.score = 99;
    expect(verifyAttempt(forged).verified).toBe(false);
    const missing = structuredClone(a);
    missing.events.splice(2, 1);
    expect(verifyAttempt(missing).verified).toBe(false);
    a.state.devices.sw1.hostname = "forged";
    expect(verifyAttempt(a).verified).toBe(false);
  });
  it("serializes CLI modes per device and rejects stale or submitted mutations", () => {
    const a = newAttempt("id", "owner", "shutdown");
    commandAttempt(a, "sw1", "enable", 0);
    expect(a.sessions.pc1.mode).toBe("user");
    expect(() => commandAttempt(a, "sw1", "conf t", 0)).toThrow("تغيّرت");
    const view = submitAttempt(a, 1);
    expect(view.evaluation?.passed).toBe(false);
    expect("events" in view).toBe(false);
    expect("userId" in view).toBe(false);
    expect(() => commandAttempt(a, "sw1", "conf t", 2)).toThrow("تم تسليم");
  });
  it("reset retains audit history, restores baseline and advances generation", () => {
    const a = newAttempt("id", "owner", "shutdown");
    commandAttempt(a, "sw1", "enable", 0);
    resetAttempt(a, 1);
    expect(a.generation).toBe(1);
    expect(a.sessions.sw1.mode).toBe("user");
    expect(a.events.map((e) => e.type)).toEqual(["start", "command", "reset"]);
    expect(configOf(a.state.devices.sw1)).toEqual(
      configOf(initialState("shutdown").devices.sw1),
    );
  });
});
