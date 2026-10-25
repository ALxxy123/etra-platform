import { z } from "zod";
import type {
  CliSession,
  CliResult,
  NetworkState,
  Evaluation,
  Scenario,
} from "./types";
import {
  device,
  port,
  configOf,
  validHost,
  ipv4,
  canonicalJson,
} from "./state";
import { execute, prompt } from "./cli";
import { connectivity } from "./connectivity";
import { initialState, SCENARIOS } from "./scenarios";

const id = z
  .string()
  .regex(/^[a-z][a-z0-9]{0,31}$/)
  .refine((v) => !["constructor", "prototype"].includes(v), "معرف محجوز");
const ascii = z
  .string()
  .max(256)
  .regex(/^[\x20-\x7e]*$/);
const vlan = z.number().int().min(1).max(4094);
const name = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const cliMode = z.enum(["user", "privileged", "config", "interface", "vlan"]);
const kind = z.enum(["pc", "switch", "router"]);
export const referenceCommandSchema = z
  .object({
    id,
    title: z.string().min(2).max(80),
    description: z.string().max(500),
    syntax: ascii
      .min(2)
      .refine(
        (v) =>
          /^[a-z][a-z0-9-]*(?: (?:[A-Za-z0-9./_-]+|\{(?:vlan|interface|ip|mask|name)\}))*$/.test(
            v,
          ),
        "صيغة أمر غير صالحة",
      ),
    modes: z.array(cliMode).min(1).max(5),
    devices: z.array(kind).min(1).max(3),
    expansion: z.array(ascii.min(1)).min(1).max(12),
  })
  .strict()
  .superRefine((c, ctx) => {
    const variables = [...c.syntax.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    const bad = (message: string) => ctx.addIssue({ code: "custom", message });
    if (new Set(variables).size !== variables.length)
      bad("متغيرات صيغة الأمر يجب ألا تتكرر");
    if (
      [
        "en",
        "conf",
        "int",
        "sh",
        "wr",
        "enable",
        "configure",
        "show",
        "ping",
        "ip",
        "ipconfig",
        "description",
        "interface",
        "vlan",
        "name",
        "hostname",
        "switchport",
        "no",
        "shutdown",
        "shut",
        "exit",
        "end",
        "do",
        "write",
        "copy",
        "reload",
        "clear",
        "help",
        "disable",
      ].includes(c.syntax.split(" ")[0])
    )
      bad("لا تستبدل أمرًا أساسيًا؛ اختر اسم أمر مركب خاص بك");
    for (const line of c.expansion) {
      if (/[{}]/.test(line.replace(/\{(?:vlan|interface|ip|mask|name)\}/g, "")))
        bad("متغير توسعة غير معروف");
      for (const m of line.matchAll(/\{(\w+)\}/g))
        if (!variables.includes(m[1]))
          bad("متغير التوسعة غير موجود في صيغة الأمر");
      if (
        !/^(enable$|configure terminal$|hostname |interface |vlan |name |switchport |shutdown$|no shutdown$|no vlan |ip |no ip address$|description |show |ping |copy running-config startup-config$|write memory$|reload$|clear mac address-table dynamic$|exit$|end$|disable$|do (show |ping ))/.test(
          line,
        )
      )
        bad("التوسعة يجب أن تستخدم عمليات المحرك المدعومة");
    }
  });
export type ReferenceCommand = z.infer<typeof referenceCommandSchema>;
export const librarySchema = z
  .array(referenceCommandSchema)
  .max(32)
  .superRefine((commands, ctx) => {
    if (
      new Set(commands.map((c) => c.id)).size !== commands.length ||
      new Set(commands.map((c) => c.syntax.split(" ")[0])).size !==
        commands.length
    )
      ctx.addIssue({
        code: "custom",
        message: "معرفات وأسماء الأوامر يجب أن تكون فريدة",
      });
  });
const portSchema = z
  .object({
    name: z.string().regex(/^(Ethernet0|GigabitEthernet0\/(?:[0-9]|1[0-6]))$/),
    adminUp: z.boolean(),
    mode: z.enum(["access", "trunk", "routed"]),
    accessVlan: vlan,
    nativeVlan: vlan,
    allowedVlans: z.union([z.literal("all"), z.array(vlan).max(4094)]),
    ip: z.string().max(15).optional(),
    mask: z.string().max(15).optional(),
    description: ascii.max(80),
  })
  .strict()
  .superRefine((p, ctx) => {
    if ((p.ip || p.mask) && (!p.ip || !p.mask || !validHost(p.ip, p.mask)))
      ctx.addIssue({
        code: "custom",
        message: "عنوان IP أو قناع شبكة غير صالح",
      });
  });
const deviceSchema = z
  .object({
    id,
    kind,
    hostname: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,31}$/),
    x: z.number().min(-2000).max(5000),
    y: z.number().min(-2000).max(5000),
    ports: z.array(portSchema).min(1).max(16),
    vlans: z.array(z.object({ id: vlan, name }).strict()).max(64),
    gateway: z.string().max(15).optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    const bad = (message: string) => ctx.addIssue({ code: "custom", message });
    if (
      new Set(d.ports.map((p) => p.name)).size !== d.ports.length ||
      new Set(d.vlans.map((v) => v.id)).size !== d.vlans.length
    )
      bad("منافذ أو VLAN مكررة");
    if (
      d.kind === "pc" &&
      (d.ports.length !== 1 || d.ports[0].name !== "Ethernet0")
    )
      bad("PC يحتاج منفذ Ethernet0 واحدًا");
    if (
      d.ports.some((p) =>
        d.kind === "switch"
          ? p.mode === "routed" || p.name === "Ethernet0" || !!p.ip
          : p.mode !== "routed",
      )
    )
      bad("نوع المنفذ لا يوافق نوع الجهاز");
    if (d.kind === "router" && d.ports.some((p) => p.name === "Ethernet0"))
      bad("الراوتر يستخدم GigabitEthernet");
    if (d.gateway && (d.kind !== "pc" || ipv4(d.gateway) === undefined))
      bad("Default Gateway صالح للحاسب فقط");
    if (d.kind === "switch" && !d.vlans.some((v) => v.id === 1))
      bad("VLAN 1 إلزامية للسويتش");
    if (d.kind !== "switch" && d.vlans.length) bad("VLANs للسويتش فقط");
  });
const endpoint = z.object({ device: id, port: z.string().max(32) }).strict();
const base = { id, label: z.string().min(2).max(140), deviceId: id };
export const goalSchema = z.discriminatedUnion("kind", [
  z
    .object({
      ...base,
      kind: z.literal("connectivity"),
      targetDeviceId: id,
      expected: z.boolean(),
    })
    .strict(),
  z.object({ ...base, kind: z.literal("saved") }).strict(),
  z
    .object({ ...base, kind: z.literal("hostname"), name: z.string().max(32) })
    .strict(),
  z
    .object({ ...base, kind: z.literal("vlan"), vlan, name: name.optional() })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal("portUp"),
      port: z.string().max(32),
      expected: z.boolean(),
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal("accessVlan"),
      port: z.string().max(32),
      vlan,
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal("trunk"),
      port: z.string().max(32),
      allowed: z.array(vlan).min(1).max(64),
      nativeVlan: vlan,
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal("ip"),
      port: z.string().max(32),
      ip: z.string().max(15),
      mask: z.string().max(15),
    })
    .strict(),
]);
export type LabGoal = z.infer<typeof goalSchema>;
export const labDefinitionSchema = z
  .object({
    title: z.string().min(3).max(100),
    description: z.string().min(10).max(2000),
    difficulty: z.enum(["أساسي", "متوسط", "متقدم"]),
    minutes: z.number().int().min(1).max(180),
    objectives: z.array(z.string().min(2).max(200)).min(1).max(16),
    hints: z.array(z.string().min(2).max(500)).max(8),
    devices: z.array(deviceSchema).min(2).max(24),
    links: z.array(z.object({ id, a: endpoint, b: endpoint }).strict()).max(64),
    goals: z.array(goalSchema).min(1).max(24),
    commands: librarySchema,
    solution: z
      .array(z.object({ deviceId: id, command: ascii.min(1) }).strict())
      .max(300),
  })
  .strict()
  .superRefine((lab, ctx) => {
    const devices = new Map(lab.devices.map((d) => [d.id, d]));
    const bad = (message: string) => ctx.addIssue({ code: "custom", message });
    if (devices.size !== lab.devices.length) bad("معرفات الأجهزة مكررة");
    if (
      new Set(lab.links.map((l) => l.id)).size !== lab.links.length ||
      new Set(lab.goals.map((g) => g.id)).size !== lab.goals.length
    )
      bad("معرفات الروابط أو الشروط مكررة");
    const used = new Set<string>();
    for (const l of lab.links) {
      if (l.a.device === l.b.device) bad("لا يمكن ربط الجهاز بنفسه");
      for (const e of [l.a, l.b]) {
        const key = `${e.device}:${e.port}`;
        if (!devices.get(e.device)?.ports.some((p) => p.name === e.port))
          bad("الرابط يشير إلى منفذ غير موجود");
        if (used.has(key)) bad("كل منفذ يقبل كابلًا واحدًا");
        used.add(key);
      }
    }
    for (const g of lab.goals) {
      const d = devices.get(g.deviceId);
      if (!d || ("port" in g && !d.ports.some((p) => p.name === g.port)))
        bad("شرط التقييم يشير إلى جهاز أو منفذ غير موجود");
      if (
        g.kind === "connectivity" &&
        (!devices.has(g.targetDeviceId) ||
          g.targetDeviceId === g.deviceId ||
          d?.kind === "switch" ||
          devices.get(g.targetDeviceId)?.kind === "switch")
      )
        bad("شرط الاتصال يحتاج جهازَي PC/Router مختلفين");
      if (
        (g.kind === "vlan" || g.kind === "trunk" || g.kind === "accessVlan") &&
        d?.kind !== "switch"
      )
        bad("شرط VLAN/Trunk يحتاج سويتش");
      if (g.kind === "ip" && !validHost(g.ip, g.mask))
        bad("عنوان شرط التقييم غير صالح");
    }
    if (lab.solution.some((s) => !devices.has(s.deviceId)))
      bad("الحل يشير إلى جهاز غير موجود");
  });
export type LabDefinition = z.infer<typeof labDefinitionSchema>;
export type DeviceBlueprint = LabDefinition["devices"][number];
export function blueprintOf(state: NetworkState): DeviceBlueprint[] {
  return Object.values(state.devices).map((d) => ({
    id: d.id,
    kind: d.kind,
    hostname: d.hostname,
    x: d.x,
    y: d.y,
    ports: Object.values(d.ports).map(({ rx: _rx, tx: _tx, ...p }) => p),
    vlans: Object.entries(d.vlans).map(([id, name]) => ({
      id: Number(id),
      name,
    })),
    ...(d.gateway ? { gateway: d.gateway } : {}),
  }));
}
export function stateFromDefinition(lab: LabDefinition): NetworkState {
  const devices = Object.fromEntries(
    lab.devices.map((b, i) => {
      const d = device(b.id, b.kind, b.x, b.y, i + 1);
      d.hostname = b.hostname;
      d.ports = Object.fromEntries(
        b.ports.map((p) => [
          p.name,
          { ...port(p.name, p.mode), ...structuredClone(p) },
        ]),
      );
      d.vlans = Object.fromEntries(b.vlans.map((v) => [v.id, v.name]));
      d.gateway = b.gateway;
      d.startup = configOf(d);
      return [d.id, d];
    }),
  );
  return { devices, links: structuredClone(lab.links) };
}
export function metadata(lab: LabDefinition, id: string): Scenario {
  return {
    id,
    title: lab.title,
    description: lab.description,
    difficulty: lab.difficulty,
    minutes: lab.minutes,
    objectives: [...lab.objectives],
    hints: [...lab.hints],
    commandReference: lab.commands.map((c) => ({
      title: c.title,
      syntax: c.syntax,
      description: c.description,
    })),
  };
}
export function evaluateDefinition(
  lab: LabDefinition,
  state: NetworkState,
): Evaluation {
  const checks = lab.goals.map((g) => {
    const d = state.devices[g.deviceId];
    let passed = false;
    if (d)
      switch (g.kind) {
        case "saved":
          passed = canonicalJson(configOf(d)) === canonicalJson(d.startup);
          break;
        case "hostname":
          passed = d.hostname === g.name;
          break;
        case "vlan":
          passed = !!d.vlans[g.vlan] && (!g.name || d.vlans[g.vlan] === g.name);
          break;
        case "portUp":
          passed = d.ports[g.port]?.adminUp === g.expected;
          break;
        case "accessVlan":
          passed =
            d.ports[g.port]?.mode === "access" &&
            d.ports[g.port]?.accessVlan === g.vlan;
          break;
        case "trunk": {
          const p = d.ports[g.port];
          const allowed = p?.allowedVlans;
          passed =
            !!p &&
            p.mode === "trunk" &&
            p.nativeVlan === g.nativeVlan &&
            (allowed === "all" || g.allowed.every((v) => allowed?.includes(v)));
          break;
        }
        case "ip":
          passed =
            d.ports[g.port]?.ip === g.ip && d.ports[g.port]?.mask === g.mask;
          break;
        case "connectivity": {
          const target = state.devices[g.targetDeviceId];
          const ip = target
            ? Object.values(target.ports).find((p) => p.ip)?.ip
            : undefined;
          passed =
            !!ip && connectivity(state, g.deviceId, ip).success === g.expected;
          break;
        }
      }
    return { id: g.id, label: g.label, passed };
  });
  return {
    score: Math.round(
      (checks.filter((c) => c.passed).length / checks.length) * 100,
    ),
    passed: checks.every((c) => c.passed),
    checks,
  };
}
export function executeWithReference(
  state: NetworkState,
  deviceId: string,
  session: CliSession,
  raw: string,
  commands: ReferenceCommand[],
): CliResult {
  const d = state.devices[deviceId];
  if (!d) throw new Error("Unknown device");
  if (raw.length > 256 || /[^\x20-\x7e]/.test(raw))
    return {
      ok: false,
      changed: false,
      prompt: prompt(d, session),
      output: "% Printable ASCII command required (max 256 characters).",
    };
  if (raw.trim() === "?") {
    const base = execute(state, deviceId, session, raw);
    return {
      ...base,
      output:
        base.output +
        "\n" +
        commands
          .filter(
            (c) => c.modes.includes(session.mode) && c.devices.includes(d.kind),
          )
          .map((c) => c.syntax)
          .join("\n"),
    };
  }
  const tokens = raw.trim().split(/\s+/),
    match = commands.find(
      (c) => c.syntax.split(" ")[0] === tokens[0]?.toLowerCase(),
    );
  if (!match) return execute(state, deviceId, session, raw);
  const invalid = (output: string): CliResult => ({
    ok: false,
    changed: false,
    prompt: prompt(d, session),
    output: `% ${output}`,
  });
  if (!match.modes.includes(session.mode) || !match.devices.includes(d.kind))
    return invalid("Custom command is not available for this device/mode.");
  const pattern = match.syntax.split(" "),
    values: Record<string, string> = {};
  if (tokens.length !== pattern.length)
    return invalid(`Syntax: ${match.syntax}`);
  for (let i = 1; i < pattern.length; i++) {
    const variable = pattern[i].match(/^\{(\w+)\}$/)?.[1];
    if (!variable) {
      if (tokens[i].toLowerCase() !== pattern[i].toLowerCase())
        return invalid(`Syntax: ${match.syntax}`);
      continue;
    }
    const v = tokens[i];
    if (
      !/^[A-Za-z0-9./_-]{1,32}$/.test(v) ||
      (variable === "vlan" &&
        (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 4094)) ||
      ((variable === "ip" || variable === "mask") && ipv4(v) === undefined)
    )
      return invalid("Invalid command parameter.");
    values[variable] = v;
  }
  const draft = structuredClone(state),
    mode = { ...session },
    outputs: string[] = [];
  let changed = false;
  for (const template of match.expansion) {
    const line = template.replace(/\{(\w+)\}/g, (_m, v: string) => values[v]),
      result = execute(draft, deviceId, mode, line);
    if (!result.ok)
      return invalid(`Custom command cancelled: ${result.output}`);
    if (result.output) outputs.push(result.output);
    changed ||= result.changed;
  }
  state.devices = draft.devices;
  state.links = draft.links;
  delete session.interface;
  delete session.vlan;
  Object.assign(session, mode);
  return {
    ok: true,
    changed,
    prompt: prompt(state.devices[deviceId], session),
    output: outputs.join("\n"),
  };
}
export function testDefinition(lab: LabDefinition) {
  const state = stateFromDefinition(lab),
    baseline = evaluateDefinition(lab, state);
  const sessions: Record<string, CliSession> = Object.fromEntries(
    Object.keys(state.devices).map((id) => [id, { mode: "user" }]),
  );
  const transcript = lab.solution.map((step) => ({
    ...step,
    ...executeWithReference(
      state,
      step.deviceId,
      sessions[step.deviceId],
      step.command,
      lab.commands,
    ),
  }));
  const evaluation = evaluateDefinition(lab, state);
  return {
    valid:
      !baseline.passed && evaluation.passed && transcript.every((t) => t.ok),
    baseline,
    evaluation,
    transcript,
    state,
  };
}

/** Editable copies: the built-in catalog itself stays immutable. */
export function labTemplate(id: "vlan" | "trunk" | "shutdown"): LabDefinition {
  const state = initialState(id),
    scenario = SCENARIOS.find((s) => s.id === id)!;
  const lab: LabDefinition = {
    title: scenario.title,
    description: scenario.description,
    difficulty: scenario.difficulty as LabDefinition["difficulty"],
    minutes: scenario.minutes,
    objectives: [...scenario.objectives],
    hints: [...scenario.hints],
    devices: blueprintOf(state),
    links: state.links,
    commands: [],
    goals: [],
    solution: [],
  };
  const add = (goal: LabGoal) => lab.goals.push(goal);
  const run = (deviceId: string, commands: string[]) =>
    lab.solution.push(...commands.map((command) => ({ deviceId, command })));
  for (const pc of lab.devices.filter((d) => d.kind === "pc")) {
    add({
      id: `ip${pc.id}`,
      kind: "ip",
      label: `بقاء عنوان ${pc.hostname}`,
      deviceId: pc.id,
      port: "Ethernet0",
      ip: pc.ports[0].ip!,
      mask: pc.ports[0].mask!,
    });
    add({
      id: `up${pc.id}`,
      kind: "portUp",
      label: `بقاء ${pc.hostname} نشطًا`,
      deviceId: pc.id,
      port: "Ethernet0",
      expected: true,
    });
  }
  add({
    id: "ping",
    kind: "connectivity",
    label: "اتصال الحاسبين",
    deviceId: "pc1",
    targetDeviceId: "pc2",
    expected: true,
  });
  if (id === "vlan") {
    for (const [vlan, name] of [
      [10, "TRAINING"],
      [20, "GUEST"],
    ] as const)
      add({
        id: `vlan${vlan}`,
        kind: "vlan",
        label: `VLAN ${vlan} باسم ${name}`,
        deviceId: "sw1",
        vlan,
        name,
      });
    for (const n of [1, 2, 3]) {
      const port = `GigabitEthernet0/${n}`;
      add({
        id: `access${n}`,
        kind: "accessVlan",
        label: `تعيين Gi0/${n}`,
        deviceId: "sw1",
        port,
        vlan: n === 3 ? 20 : 10,
      });
      add({
        id: `port${n}`,
        kind: "portUp",
        label: `بقاء Gi0/${n} نشطًا`,
        deviceId: "sw1",
        port,
        expected: true,
      });
    }
    add({
      id: "isolate",
      kind: "connectivity",
      label: "عزل حاسب الضيوف",
      deviceId: "pc1",
      targetDeviceId: "pc3",
      expected: false,
    });
    run("sw1", [
      "enable",
      "configure terminal",
      "vlan 10",
      "name TRAINING",
      "exit",
      "vlan 20",
      "name GUEST",
      "exit",
    ]);
    for (const n of [1, 2, 3])
      run("sw1", [
        `interface gi0/${n}`,
        `switchport access vlan ${n === 3 ? 20 : 10}`,
        "exit",
      ]);
    run("sw1", ["end", "write memory"]);
  } else if (id === "trunk") {
    for (const deviceId of ["sw1", "sw2"]) {
      add({
        id: `trunk${deviceId}`,
        kind: "trunk",
        label: `إعداد Trunk ${deviceId.toUpperCase()}`,
        deviceId,
        port: "GigabitEthernet0/4",
        allowed: [10, 20],
        nativeVlan: 1,
      });
      run(deviceId, [
        "enable",
        "configure terminal",
        "interface gi0/4",
        "switchport mode trunk",
        "switchport trunk allowed vlan 10,20",
        "end",
        "write memory",
      ]);
    }
  } else {
    add({
      id: "portup",
      kind: "portUp",
      label: "تفعيل Gi0/2",
      deviceId: "sw1",
      port: "GigabitEthernet0/2",
      expected: true,
    });
    run("sw1", [
      "enable",
      "configure terminal",
      "interface gi0/2",
      "no shutdown",
      "end",
      "write memory",
    ]);
  }
  for (const d of lab.devices.filter((d) => d.kind === "switch"))
    add({
      id: `saved${d.id}`,
      kind: "saved",
      label: `حفظ ${d.hostname}`,
      deviceId: d.id,
    });
  return labDefinitionSchema.parse(lab);
}
