import type { NetworkState, Scenario, Evaluation, Check } from "./types";
import { device, configOf, canonicalJson } from "./state";
import { connectivity } from "./connectivity";

export const SCENARIOS: Scenario[] = [
  {
    id: "vlan",
    title: "تقسيم الشبكة باستخدام VLAN",
    difficulty: "أساسي",
    minutes: 15,
    description:
      "انقل حاسبي فريق التدريب إلى VLAN 10، وأبقِ حاسب الضيوف في VLAN 20. اختبر الاتصال والعزل ثم احفظ الإعدادات.",
    objectives: [
      "إنشاء VLAN 10 باسم TRAINING وVLAN 20 باسم GUEST",
      "تعيين Gi0/1 وGi0/2 إلى VLAN 10 وGi0/3 إلى VLAN 20",
      "اتصال PC1 مع PC2 وعزل PC3",
      "حفظ إعدادات SW1 في startup-config",
    ],
    hints: [
      "ابدأ بـ enable ثم configure terminal. افحص show vlan brief.",
      "أنشئ VLAN واسمها، ثم ادخل interface gi0/1 وحدد switchport access vlan 10.",
      "اختبر ping من PC1 إلى 192.168.10.20 ثم إلى 192.168.10.30. احفظ بـ copy running-config startup-config.",
    ],
  },
  {
    id: "trunk",
    title: "إصلاح رابط Trunk",
    difficulty: "متوسط",
    minutes: 20,
    description:
      "يوجد حاسب في كل سويتش داخل VLAN 10. أصلح الرابط بين السويتشين ليحمل VLAN 10 و20 مع Native VLAN 1، ثم احفظ إعداداتهما.",
    objectives: [
      "ضبط Gi0/4 على السويتشين بوضع trunk",
      "السماح بـ VLAN 10 و20 في كلا طرفي الرابط",
      "توحيد Native VLAN على 1",
      "نجاح ping بين الحاسبين وحفظ السويتشين",
    ],
    hints: [
      "افحص show interfaces trunk على SW1 وSW2.",
      "الرابط بين Gi0/4 في السويتشين. استخدم switchport mode trunk وswitchport trunk allowed vlan 10,20.",
      "الطرفان يحتاجان الإعداد. اختبر PC1 إلى 192.168.10.20 ثم احفظ كل سويتش.",
    ],
  },
  {
    id: "shutdown",
    title: "استعادة منفذ متوقف",
    difficulty: "أساسي",
    minutes: 10,
    description:
      "تعذر وصول PC1 إلى PC2 على الشبكة المحلية. اكتشف المنفذ المتوقف، فعّله دون تغيير العناوين، ثم تحقق من الحفظ.",
    objectives: [
      "تشخيص المنفذ المتوقف في SW1",
      "تفعيل Gi0/2 مع بقاء عناوين الأجهزة",
      "نجاح ping بين PC1 وPC2",
      "حفظ إعدادات SW1",
    ],
    hints: [
      "افحص show interfaces status. administratively down تعني shutdown.",
      "ادخل interface gi0/2 ثم no shutdown.",
      "اختبر ping 192.168.10.20 من PC1. استخدم end ثم write memory.",
    ],
  },
];
export function initialState(id: string): NetworkState {
  if (!SCENARIOS.some((s) => s.id === id)) throw new Error("Unknown scenario");
  const sw1 = device("sw1", "switch", 350, 200, 1);
  const pc1 = device("pc1", "pc", 80, 70, 11),
    pc2 = device("pc2", "pc", 650, 70, 12);
  const router = device("r1", "router", 350, 430, 21);
  router.ports["GigabitEthernet0/0"].ip = "192.168.10.1";
  router.ports["GigabitEthernet0/0"].mask = "255.255.255.0";
  const state: NetworkState = {
    devices: { sw1, pc1, pc2, r1: router },
    links: [],
  };
  for (const [d, ip] of [
    [pc1, "192.168.10.10"],
    [pc2, "192.168.10.20"],
  ] as const) {
    d.ports.Ethernet0.ip = ip;
    d.ports.Ethernet0.mask = "255.255.255.0";
    d.gateway = "192.168.10.1";
  }
  const cable = (a: string, ap: string, b: string, bp: string) =>
    state.links.push({
      id: `link${state.links.length + 1}`,
      a: { device: a, port: ap },
      b: { device: b, port: bp },
    });
  cable("pc1", "Ethernet0", "sw1", "GigabitEthernet0/1");
  cable("r1", "GigabitEthernet0/0", "sw1", "GigabitEthernet0/3");
  if (id === "trunk") {
    const sw2 = device("sw2", "switch", 650, 280, 2);
    state.devices.sw2 = sw2;
    sw1.x = 250;
    pc2.x = 780;
    sw1.vlans = { "1": "default", "10": "TRAINING", "20": "GUEST" };
    sw2.vlans = { ...sw1.vlans };
    sw1.ports["GigabitEthernet0/1"].accessVlan = 10;
    sw1.ports["GigabitEthernet0/3"].accessVlan = 10;
    sw2.ports["GigabitEthernet0/1"].accessVlan = 10;
    sw1.ports["GigabitEthernet0/4"].mode = "trunk";
    sw1.ports["GigabitEthernet0/4"].allowedVlans = [20];
    cable("pc2", "Ethernet0", "sw2", "GigabitEthernet0/1");
    cable("sw1", "GigabitEthernet0/4", "sw2", "GigabitEthernet0/4");
  } else {
    cable("pc2", "Ethernet0", "sw1", "GigabitEthernet0/2");
    if (id === "vlan") {
      // Third port is the guest PC in this scenario; router remains connected on Gi0/4.
      state.links = state.links.filter((l) => l.a.device !== "r1");
      const pc3 = device("pc3", "pc", 80, 390, 13);
      pc3.ports.Ethernet0.ip = "192.168.10.30";
      pc3.ports.Ethernet0.mask = "255.255.255.0";
      state.devices.pc3 = pc3;
      cable("pc3", "Ethernet0", "sw1", "GigabitEthernet0/3");
      cable("r1", "GigabitEthernet0/0", "sw1", "GigabitEthernet0/4");
    } else sw1.ports["GigabitEthernet0/2"].adminUp = false;
  }
  // IDs remain unique even when a scenario rewires its initial fixed topology.
  state.links.forEach((l, i) => {
    l.id = `link${i + 1}`;
  });
  Object.values(state.devices).forEach((d) => {
    d.startup = configOf(d);
  });
  return state;
}
export function evaluate(scenarioId: string, state: NetworkState): Evaluation {
  const checks: Check[] = [];
  const add = (id: string, label: string, passed: boolean) =>
    checks.push({ id, label, passed });
  const sw = state.devices.sw1;
  if (scenarioId === "vlan") {
    add(
      "vlans",
      "إنشاء VLAN 10 و20 بالأسماء المطلوبة",
      sw.vlans[10] === "TRAINING" && sw.vlans[20] === "GUEST",
    );
    add(
      "ports",
      "توزيع المنافذ على VLAN الصحيحة",
      [1, 2, 3].every(
        (n) =>
          sw.ports[`GigabitEthernet0/${n}`].mode === "access" &&
          sw.ports[`GigabitEthernet0/${n}`].accessVlan === (n === 3 ? 20 : 10),
      ),
    );
    add(
      "isolation",
      "عزل الضيوف مع بقاء منفذ PC3 نشطًا",
      sw.ports["GigabitEthernet0/3"].adminUp &&
        !connectivity(state, "pc1", "192.168.10.30").success,
    );
  } else if (scenarioId === "trunk") {
    for (const id of ["sw1", "sw2"]) {
      const p = state.devices[id].ports["GigabitEthernet0/4"];
      const allowed = p.allowedVlans;
      add(
        id,
        `إعداد Trunk في ${id.toUpperCase()}`,
        p.mode === "trunk" &&
          p.nativeVlan === 1 &&
          (allowed === "all" || [10, 20].every((v) => allowed.includes(v))),
      );
    }
  } else if (scenarioId === "shutdown")
    add(
      "port-up",
      "تفعيل المنفذ Gi0/2",
      sw.ports["GigabitEthernet0/2"].adminUp,
    );
  else throw new Error("Unknown scenario");
  add(
    "addresses",
    "بقاء عناوين الأجهزة الأصلية",
    state.devices.pc1.ports.Ethernet0.ip === "192.168.10.10" &&
      state.devices.pc2.ports.Ethernet0.ip === "192.168.10.20" &&
      ["pc1", "pc2"].every(
        (id) => state.devices[id].ports.Ethernet0.mask === "255.255.255.0",
      ) &&
      (scenarioId !== "vlan" ||
        state.devices.pc3.ports.Ethernet0.ip === "192.168.10.30"),
  );
  add(
    "ping",
    "نجاح اتصال PC1 مع PC2 في الاتجاهين",
    connectivity(state, "pc1", "192.168.10.20").success &&
      connectivity(state, "pc2", "192.168.10.10").success,
  );
  for (const d of Object.values(state.devices).filter(
    (d) => d.kind === "switch",
  ))
    add(
      `saved-${d.id}`,
      `حفظ إعدادات ${d.hostname}`,
      canonicalJson(configOf(d)) === canonicalJson(d.startup),
    );
  return {
    score: Math.round(
      (checks.filter((c) => c.passed).length / checks.length) * 100,
    ),
    passed: checks.every((c) => c.passed),
    checks,
  };
}
