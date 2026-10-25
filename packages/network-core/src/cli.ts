import type {
  CliMode,
  CliResult,
  CliSession,
  Device,
  NetworkState,
} from "./types";
import { configOf, ipv4, linkUp, normalizeInterface, validHost } from "./state";
import { connectivity } from "./connectivity";

export function prompt(d: Device, s: CliSession): string {
  return `${d.hostname}${({ user: ">", privileged: "#", config: "(config)#", interface: "(config-if)#", vlan: "(config-vlan)#" } as const)[s.mode]}`;
}
const aliases: Record<string, string> = {
  en: "enable",
  conf: "configure",
  t: "terminal",
  int: "interface",
  sh: "show",
  run: "running-config",
  start: "startup-config",
  shut: "shutdown",
  wr: "write",
  mem: "memory",
};
export const CLI_HELP: Record<CliMode, string[]> = {
  user: [
    "enable",
    "show interfaces",
    "show vlan brief",
    "show mac address-table",
    "ping <IPv4>",
    "ipconfig (PC)",
    "ip address <IPv4> <mask> (PC)",
    "ip default-gateway <IPv4> (PC)",
  ],
  privileged: [
    "configure terminal",
    "show running-config",
    "show startup-config",
    "show interfaces [status|trunk|<interface>]",
    "show ip interface brief",
    "show vlan brief",
    "show mac address-table",
    "ping <IPv4>",
    "copy running-config startup-config",
    "write memory",
    "reload",
    "clear mac address-table dynamic",
    "disable",
  ],
  config: [
    "hostname <name>",
    "interface <name>",
    "vlan <1-4094> (Switch)",
    "no vlan <2-4094>",
    "do <exec command>",
    "exit",
    "end",
  ],
  interface: [
    "switchport mode access|trunk",
    "switchport access vlan <id>",
    "switchport trunk allowed vlan <list|all|none|add list|remove list>",
    "switchport trunk native vlan <id>",
    "shutdown",
    "no shutdown",
    "description <text>",
    "ip address <IPv4> <mask> (Router)",
    "no ip address",
    "do <exec command>",
    "exit",
    "end",
  ],
  vlan: ["name <name>", "do <exec command>", "exit", "end"],
};
export function vlanList(value: string): number[] | undefined {
  const result = new Set<number>();
  if (!value || !/^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(value)) return;
  for (const item of value.split(",")) {
    const [first, last = first] = item.split("-").map(Number);
    if (first < 1 || last > 4094 || first > last) return;
    for (let v = first; v <= last; v++) result.add(v);
  }
  return [...result].sort((a, b) => a - b);
}
export function runningConfig(d: Device, startup = false): string {
  const c = startup ? d.startup : configOf(d);
  const lines = ["! ETRA simulated configuration", `hostname ${c.hostname}`];
  if (d.kind === "switch")
    for (const [v, name] of Object.entries(c.vlans))
      lines.push(`vlan ${v}`, ` name ${name}`, "!");
  if (c.gateway) lines.push(`ip default-gateway ${c.gateway}`);
  for (const p of Object.values(c.ports)) {
    lines.push(`interface ${p.name}`);
    if (p.description) lines.push(` description ${p.description}`);
    if (d.kind === "switch") {
      lines.push(
        ` switchport mode ${p.mode}`,
        ` switchport access vlan ${p.accessVlan}`,
      );
      if (p.mode === "trunk")
        lines.push(
          ` switchport trunk native vlan ${p.nativeVlan}`,
          ` switchport trunk allowed vlan ${p.allowedVlans === "all" ? "all" : p.allowedVlans.join(",") || "none"}`,
        );
    }
    if (p.ip) lines.push(` ip address ${p.ip} ${p.mask}`);
    lines.push(p.adminUp ? " no shutdown" : " shutdown", "!");
  }
  lines.push("end");
  return lines.join("\n");
}
export function execute(
  state: NetworkState,
  deviceId: string,
  session: CliSession,
  raw: string,
): CliResult {
  const d = state.devices[deviceId];
  if (!d) throw new Error("Unknown device");
  const result = (output = "", ok = true, changed = false): CliResult => ({
    output,
    ok,
    changed,
    prompt: prompt(d, session),
  });
  const invalid = (
    text = "Invalid or unsupported command in this mode. Type ? for supported commands.",
  ) => result(`% ${text}`, false);
  if (raw.length > 256 || /[^\x20-\x7e]/.test(raw))
    return invalid(
      "Commands must contain printable ASCII and be at most 256 characters.",
    );
  const clean = raw.trim().replace(/\s+/g, " ");
  if (!clean) return result();
  if (clean === "?" || clean === "help")
    return result(CLI_HELP[session.mode].join("\n"));
  const input = clean.split(" ");
  const tokens = input.map((v, i) =>
    i < 2 ? (aliases[v.toLowerCase()] ?? v.toLowerCase()) : v.toLowerCase(),
  );
  const cmd = tokens.join(" ");
  if (cmd === "exit") {
    session.mode =
      session.mode === "interface" || session.mode === "vlan"
        ? "config"
        : session.mode === "config"
          ? "privileged"
          : "user";
    delete session.interface;
    delete session.vlan;
    return result();
  }
  if (cmd === "end" && session.mode !== "user") {
    session.mode = "privileged";
    delete session.interface;
    delete session.vlan;
    return result();
  }
  if (cmd === "enable" && session.mode === "user") {
    session.mode = "privileged";
    return result();
  }
  if (cmd === "disable" && session.mode === "privileged") {
    session.mode = "user";
    return result();
  }
  if (
    cmd === "configure terminal" &&
    session.mode === "privileged" &&
    d.kind !== "pc"
  ) {
    session.mode = "config";
    return result(
      "Enter configuration commands, one per line. End with CNTL/Z.",
    );
  }
  if (
    cmd.startsWith("do ") &&
    ["config", "interface", "vlan"].includes(session.mode)
  ) {
    // Only operational commands may run through do; no nested config/reload/session transitions.
    if (
      !/^(show |ping |write memory$|copy running-config startup-config$)/.test(
        cmd.slice(3),
      )
    )
      return invalid();
    const output = execute(
      state,
      deviceId,
      { mode: "privileged" },
      clean.slice(3),
    );
    return { ...output, prompt: prompt(d, session) };
  }
  const execMode = session.mode === "user" || session.mode === "privileged";
  if (execMode && cmd.startsWith("show ")) {
    if (["show running-config", "show startup-config"].includes(cmd))
      return session.mode === "privileged"
        ? result(runningConfig(d, cmd.includes("startup")))
        : invalid("Privileged EXEC required.");
    if (cmd === "show vlan brief" && d.kind === "switch") {
      return result(
        "VLAN Name                             Status    Ports\n" +
          Object.entries(d.vlans)
            .map(
              ([v, name]) =>
                `${v.padEnd(5)}${name.padEnd(33)}active    ${Object.values(
                  d.ports,
                )
                  .filter(
                    (p) => p.mode === "access" && p.accessVlan === Number(v),
                  )
                  .map((p) => p.name.replace("GigabitEthernet", "Gi"))
                  .join(", ")}`,
            )
            .join("\n"),
      );
    }
    if (cmd === "show mac address-table" && d.kind === "switch")
      return result(
        "Vlan    Mac Address       Type       Ports\n" +
          (d.macTable
            .map(
              (e) =>
                `${String(e.vlan).padEnd(8)}${e.mac.padEnd(18)}DYNAMIC    ${e.port}`,
            )
            .join("\n") ||
            "No dynamic entries. Run a successful ping to learn source MACs."),
      );
    if (cmd === "show interfaces trunk" && d.kind === "switch")
      return result(
        "Port                  Mode   Status       Native  Allowed VLANs\n" +
          Object.values(d.ports)
            .filter((p) => p.mode === "trunk")
            .map(
              (p) =>
                `${p.name.padEnd(22)}on     ${(linkUp(state, d.id, p.name) ? "trunking" : "down").padEnd(13)}${String(p.nativeVlan).padEnd(8)}${p.allowedVlans === "all" ? "1-4094" : p.allowedVlans.join(",") || "none"}`,
            )
            .join("\n"),
      );
    if (cmd === "show interfaces status")
      return result(
        "Port                  Status                    Mode      VLAN\n" +
          Object.values(d.ports)
            .map(
              (p) =>
                `${p.name.padEnd(22)}${(!p.adminUp ? "disabled" : linkUp(state, d.id, p.name) ? "connected" : "notconnect").padEnd(26)}${p.mode.padEnd(10)}${p.mode === "trunk" ? "trunk" : p.accessVlan}`,
            )
            .join("\n"),
      );
    if (cmd === "show ip interface brief")
      return result(
        "Interface             IP-Address       Status                    Protocol\n" +
          Object.values(d.ports)
            .map(
              (p) =>
                `${p.name.padEnd(22)}${(p.ip ?? "unassigned").padEnd(17)}${(!p.adminUp ? "administratively down" : linkUp(state, d.id, p.name) ? "up" : "down").padEnd(26)}${linkUp(state, d.id, p.name) ? "up" : "down"}`,
            )
            .join("\n"),
      );
    if (
      cmd === "show interfaces" ||
      (tokens[1] === "interfaces" && tokens.length === 3)
    ) {
      const name = tokens[2] ? normalizeInterface(d, tokens[2]) : undefined;
      if (tokens[2] && !name) return invalid("Unknown interface.");
      return result(
        Object.values(d.ports)
          .filter((p) => !name || p.name === name)
          .map(
            (p) =>
              `${p.name} is ${!p.adminUp ? "administratively down" : linkUp(state, d.id, p.name) ? "up" : "down"}, line protocol is ${linkUp(state, d.id, p.name) ? "up" : "down"}\n  Description: ${p.description || "-"}\n  Mode: ${p.mode}; access VLAN: ${p.accessVlan}; native VLAN: ${p.nativeVlan}\n  Internet address: ${p.ip ?? "unassigned"} ${p.mask ?? ""}\n  ${p.rx} packets input, ${p.tx} packets output`,
          )
          .join("\n\n"),
      );
    }
    return invalid();
  }
  if (execMode && tokens[0] === "ping" && tokens.length === 2) {
    if (ipv4(tokens[1]) === undefined)
      return invalid("IPv4 literal required; DNS is not simulated.");
    const test = connectivity(state, deviceId, tokens[1], true);
    return result(
      `Sending 5 simulated ICMP Echos to ${tokens[1]}:\n${test.success ? "!!!!!" : "....."}\nSuccess rate is ${test.success ? "100 percent (5/5)" : "0 percent (0/5)"}\n${test.reason}`,
      true,
      test.success,
    );
  }
  if (execMode && d.kind === "pc") {
    if (cmd === "ipconfig")
      return result(
        `Ethernet0\n  IPv4 Address: ${d.ports.Ethernet0.ip ?? "unassigned"}\n  Subnet Mask: ${d.ports.Ethernet0.mask ?? "unassigned"}\n  Default Gateway: ${d.gateway ?? "unassigned"}`,
      );
    if (tokens[0] === "ip" && tokens[1] === "address" && tokens.length === 4) {
      if (!validHost(tokens[2], tokens[3]))
        return invalid("Invalid host IPv4 or contiguous subnet mask.");
      d.ports.Ethernet0.ip = tokens[2];
      d.ports.Ethernet0.mask = tokens[3];
      return result("", true, true);
    }
    if (
      tokens[0] === "ip" &&
      tokens[1] === "default-gateway" &&
      tokens.length === 3
    ) {
      if (ipv4(tokens[2]) === undefined)
        return invalid("Invalid gateway IPv4.");
      d.gateway = tokens[2];
      return result("", true, true);
    }
  }
  if (session.mode === "privileged") {
    if (
      cmd === "write memory" ||
      cmd === "copy running-config startup-config"
    ) {
      d.startup = configOf(d);
      return result("Building configuration...\n[OK]", true, true);
    }
    if (cmd === "reload") {
      const c = structuredClone(d.startup);
      d.hostname = c.hostname;
      d.ports = c.ports;
      d.vlans = c.vlans;
      d.gateway = c.gateway;
      d.macTable = [];
      session.mode = "user";
      return result(
        "Simulated reload complete. Startup configuration restored.",
        true,
        true,
      );
    }
    if (cmd === "clear mac address-table dynamic" && d.kind === "switch") {
      d.macTable = [];
      return result("", true, true);
    }
  }
  if (session.mode === "config") {
    if (tokens[0] === "hostname" && input.length === 2) {
      if (!/^[a-zA-Z][a-zA-Z0-9-]{0,31}$/.test(input[1]))
        return invalid(
          "Hostname: 1-32 letters, digits or hyphens; start with a letter.",
        );
      d.hostname = input[1];
      return result("", true, true);
    }
    if (tokens[0] === "interface" && tokens.length === 2) {
      const name = normalizeInterface(d, tokens[1]);
      if (!name) return invalid("Unknown interface.");
      session.mode = "interface";
      session.interface = name;
      return result();
    }
    if (d.kind === "switch" && tokens[0] === "vlan" && tokens.length === 2) {
      const list = vlanList(tokens[1]);
      if (!list || list.length !== 1)
        return invalid("Single VLAN ID in range 1-4094 required.");
      const v = list[0];
      d.vlans[v] ??= `VLAN${String(v).padStart(4, "0")}`;
      session.mode = "vlan";
      session.vlan = v;
      return result("", true, true);
    }
    if (
      d.kind === "switch" &&
      tokens[0] === "no" &&
      tokens[1] === "vlan" &&
      tokens.length === 3
    ) {
      const list = vlanList(tokens[2]);
      if (!list || list.length !== 1 || list[0] === 1)
        return invalid("Cannot remove VLAN 1; provide one VLAN ID.");
      delete d.vlans[list[0]];
      d.macTable = [];
      return result("", true, true);
    }
  }
  if (session.mode === "vlan" && tokens[0] === "name" && input.length === 2) {
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(input[1]))
      return invalid(
        "VLAN name must be 1-32 letters, digits, underscores or hyphens.",
      );
    if (!session.vlan || !d.vlans[session.vlan]) return invalid();
    d.vlans[session.vlan] = input[1];
    return result("", true, true);
  }
  if (session.mode === "interface") {
    const p = session.interface ? d.ports[session.interface] : undefined;
    if (!p) return invalid("No interface selected.");
    if (cmd === "shutdown" || cmd === "no shutdown") {
      p.adminUp = cmd === "no shutdown";
      d.macTable = [];
      return result("", true, true);
    }
    if (
      tokens[0] === "description" &&
      input.length >= 2 &&
      clean.slice(12).length <= 80
    ) {
      p.description = clean.slice(12);
      return result("", true, true);
    }
    if (
      d.kind === "router" &&
      tokens[0] === "ip" &&
      tokens[1] === "address" &&
      tokens.length === 4
    ) {
      if (!validHost(tokens[2], tokens[3]))
        return invalid("Invalid host IPv4 or contiguous subnet mask.");
      p.ip = tokens[2];
      p.mask = tokens[3];
      return result("", true, true);
    }
    if (d.kind === "router" && cmd === "no ip address") {
      delete p.ip;
      delete p.mask;
      return result("", true, true);
    }
    if (d.kind === "switch") {
      if (["switchport mode access", "switchport mode trunk"].includes(cmd)) {
        p.mode = tokens[2] as "access" | "trunk";
        d.macTable = [];
        return result("", true, true);
      }
      if (/^switchport (access vlan|trunk native vlan) /.test(cmd)) {
        const trunk = tokens[1] === "trunk",
          index = trunk ? 4 : 3;
        const list = vlanList(tokens[index]);
        if (!list || list.length !== 1 || tokens.length !== index + 1)
          return invalid("Single VLAN ID in range 1-4094 required.");
        if (trunk) p.nativeVlan = list[0];
        else p.accessVlan = list[0];
        d.macTable = [];
        return result("", true, true);
      }
      if (cmd.startsWith("switchport trunk allowed vlan ")) {
        const action = tokens[4];
        if (tokens.length === 5 && (action === "all" || action === "none"))
          p.allowedVlans = action === "all" ? "all" : [];
        else {
          const modify = action === "add" || action === "remove";
          if (tokens.length !== (modify ? 6 : 5))
            return invalid("Invalid allowed VLAN list.");
          const list = vlanList(tokens[modify ? 5 : 4]);
          if (!list) return invalid("Invalid VLAN range or list.");
          const current =
            p.allowedVlans === "all"
              ? Array.from({ length: 4094 }, (_, i) => i + 1)
              : p.allowedVlans;
          p.allowedVlans = modify
            ? action === "add"
              ? [...new Set([...current, ...list])].sort((a, b) => a - b)
              : current.filter((v) => !list.includes(v))
            : list;
        }
        d.macTable = [];
        return result("", true, true);
      }
    }
  }
  return invalid();
}
