import type {
  Device,
  DeviceConfig,
  DeviceKind,
  NetworkState,
  Port,
} from "./types";

export function port(name: string, mode: Port["mode"] = "access"): Port {
  return {
    name,
    adminUp: true,
    mode,
    accessVlan: 1,
    nativeVlan: 1,
    allowedVlans: "all",
    description: "",
    rx: 0,
    tx: 0,
  };
}
export function configOf(d: Device): DeviceConfig {
  const ports = structuredClone(d.ports);
  for (const p of Object.values(ports)) {
    p.rx = 0;
    p.tx = 0;
  }
  return {
    hostname: d.hostname,
    ports,
    vlans: structuredClone(d.vlans),
    ...(d.gateway ? { gateway: d.gateway } : {}),
  };
}
export function device(
  id: string,
  kind: DeviceKind,
  x: number,
  y: number,
  suffix: number,
): Device {
  const ports =
    kind === "switch"
      ? Object.fromEntries(
          [
            "GigabitEthernet0/1",
            "GigabitEthernet0/2",
            "GigabitEthernet0/3",
            "GigabitEthernet0/4",
          ].map((n) => [n, port(n)]),
        )
      : kind === "router"
        ? Object.fromEntries(
            ["GigabitEthernet0/0", "GigabitEthernet0/1"].map((n) => [
              n,
              port(n, "routed"),
            ]),
          )
        : { Ethernet0: port("Ethernet0", "routed") };
  const config: DeviceConfig = {
    hostname: id.toUpperCase(),
    ports,
    vlans: kind === "switch" ? { "1": "default" } : {},
  };
  return {
    ...config,
    id,
    kind,
    x,
    y,
    mac: `0200.0000.${suffix.toString(16).padStart(4, "0")}`,
    startup: structuredClone(config),
    macTable: [],
  };
}
export function linkUp(
  state: NetworkState,
  deviceId: string,
  name: string,
): boolean {
  if (!state.devices[deviceId]?.ports[name]?.adminUp) return false;
  const wire = state.links.find(
    (l) =>
      (l.a.device === deviceId && l.a.port === name) ||
      (l.b.device === deviceId && l.b.port === name),
  );
  if (!wire) return false;
  const other =
    wire.a.device === deviceId && wire.a.port === name ? wire.b : wire.a;
  return !!state.devices[other.device]?.ports[other.port]?.adminUp;
}
export function normalizeInterface(
  d: Device,
  input: string,
): string | undefined {
  const value = input.toLowerCase();
  return Object.keys(d.ports).find(
    (p) =>
      p.toLowerCase() === value ||
      p.toLowerCase().replace("gigabitethernet", "gi") === value ||
      p.toLowerCase().replace("gigabitethernet", "g") === value ||
      p.toLowerCase().replace("ethernet", "e") === value,
  );
}
export function ipv4(value: string): number | undefined {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) return;
  const parts = value.split(".").map(Number);
  if (parts.some((v) => v > 255)) return;
  return parts.reduce((sum, v) => ((sum << 8) | v) >>> 0, 0);
}
export function validMask(mask: string): boolean {
  const n = ipv4(mask);
  if (n === undefined || n === 0 || n === 0xffffffff) return false;
  const inverse = ~n >>> 0;
  return (inverse & (inverse + 1)) === 0;
}
export function sameSubnet(a: string, b: string, mask: string): boolean {
  const na = ipv4(a),
    nb = ipv4(b),
    m = ipv4(mask);
  return (
    na !== undefined &&
    nb !== undefined &&
    m !== undefined &&
    (na & m) === (nb & m)
  );
}
export function validHost(ip: string, mask: string): boolean {
  const n = ipv4(ip),
    m = ipv4(mask);
  if (
    n === undefined ||
    m === undefined ||
    !validMask(mask) ||
    n >>> 24 >= 224 ||
    n >>> 24 === 0 ||
    n >>> 24 === 127
  )
    return false;
  const host = (n & ~m) >>> 0;
  return host !== 0 && host !== ~m >>> 0;
}
/** PostgreSQL JSONB may reorder object keys. Compare values without relying on insertion order. */
export function canonicalJson(value: unknown): string {
  return (
    JSON.stringify(value, (_key, v: unknown) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
              a.localeCompare(b),
            ),
          )
        : v,
    ) ?? "undefined"
  );
}
