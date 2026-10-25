import type {
  Device,
  Endpoint,
  Hop,
  NetworkState,
  ConnectivityResult,
  Port,
} from "./types";
import { linkUp, sameSubnet } from "./state";

const key = (e: Endpoint) => `${e.device}/${e.port}`;
const allowed = (d: Device, p: Port, v: number) =>
  !!d.vlans[v] && (p.allowedVlans === "all" || p.allowedVlans.includes(v));
/** BFS over wires and switch forwarding. Tags are reinterpreted at every ingress. Routers terminate L2. */
export function layer2(
  state: NetworkState,
  from: Endpoint,
  to: Endpoint,
): Hop[] | undefined {
  if (
    !linkUp(state, from.device, from.port) ||
    !linkUp(state, to.device, to.port)
  )
    return;
  const queue: { endpoint: Endpoint; tag: number | null; path: Hop[] }[] = [
    { endpoint: from, tag: null, path: [{ ...from }] },
  ];
  const seen = new Set<string>();
  while (queue.length) {
    const current = queue.shift()!;
    const wire = state.links.find(
      (l) =>
        key(l.a) === key(current.endpoint) ||
        key(l.b) === key(current.endpoint),
    );
    if (!wire) continue;
    const next = key(wire.a) === key(current.endpoint) ? wire.b : wire.a;
    if (!linkUp(state, next.device, next.port)) continue;
    const visited = `${key(next)}:${current.tag}`;
    if (seen.has(visited)) continue;
    seen.add(visited);
    const d = state.devices[next.device],
      p = d.ports[next.port];
    if (d.kind !== "switch") {
      if (key(next) === key(to) && current.tag === null)
        return [...current.path, { ...next }];
      continue;
    }
    const vlan =
      p.mode === "trunk"
        ? (current.tag ?? p.nativeVlan)
        : current.tag === null
          ? p.accessVlan
          : undefined;
    if (
      vlan === undefined ||
      !d.vlans[vlan] ||
      (p.mode === "trunk" && !allowed(d, p, vlan))
    )
      continue;
    const path: Hop[] = [...current.path, { ...next, vlan }];
    for (const outgoing of Object.values(d.ports)) {
      if (outgoing.name === p.name || !linkUp(state, d.id, outgoing.name))
        continue;
      if (outgoing.mode === "access" && outgoing.accessVlan !== vlan) continue;
      if (outgoing.mode === "trunk" && !allowed(d, outgoing, vlan)) continue;
      if (outgoing.mode === "routed") continue;
      const endpoint = { device: d.id, port: outgoing.name };
      queue.push({
        endpoint,
        tag:
          outgoing.mode === "trunk" && outgoing.nativeVlan !== vlan
            ? vlan
            : null,
        path: [...path, { ...endpoint, vlan }],
      });
    }
  }
}
function endpoints(state: NetworkState) {
  return Object.values(state.devices).flatMap((d) =>
    d.kind === "switch"
      ? []
      : Object.values(d.ports)
          .filter((p) => p.ip && p.mask)
          .map((p) => ({ d, p, endpoint: { device: d.id, port: p.name } })),
  );
}
/** One directly connected router is supported; no dynamic routing or multi-router routes. */
export function connectivity(
  state: NetworkState,
  sourceId: string,
  targetIp: string,
  learn = false,
): ConnectivityResult {
  const fail = (reason: string): ConnectivityResult => ({
    success: false,
    reason,
    path: [],
  });
  const source = state.devices[sourceId];
  if (!source || source.kind === "switch")
    return fail(
      "No Layer-3 source address. Switch management IP is not supported.",
    );
  const all = endpoints(state);
  const targets = all.filter((e) => e.p.ip === targetIp);
  if (targets.length !== 1)
    return fail(
      targets.length
        ? "Duplicate destination IP address."
        : "Destination IP is not present in this topology.",
    );
  const target = targets[0];
  const candidates = all.filter((e) => e.d.id === sourceId);
  const src =
    candidates.find((e) => sameSubnet(e.p.ip!, targetIp, e.p.mask!)) ??
    candidates[0];
  if (!src) return fail("Source IP address is not configured.");
  if (all.filter((e) => e.p.ip === src.p.ip).length !== 1)
    return fail("Duplicate source IP address.");
  if (!src.p.adminUp || !target.p.adminUp)
    return fail("An endpoint interface is administratively down.");
  if (target.d.id === sourceId)
    return { success: true, reason: "Local address.", path: [src.endpoint] };
  let path: Hop[] | undefined;
  if (
    sameSubnet(src.p.ip!, targetIp, src.p.mask!) &&
    sameSubnet(targetIp, src.p.ip!, target.p.mask!)
  ) {
    const forward = layer2(state, src.endpoint, target.endpoint);
    const reverse = layer2(state, target.endpoint, src.endpoint);
    if (forward && reverse) path = forward;
  } else if (source.kind === "pc" && source.gateway) {
    const gateway = all.find(
      (e) =>
        e.d.kind === "router" &&
        e.p.ip === source.gateway &&
        sameSubnet(src.p.ip!, e.p.ip!, src.p.mask!),
    );
    if (!gateway)
      return fail("Default gateway is missing or outside the source subnet.");
    const egress = all.find(
      (e) =>
        e.d.id === gateway.d.id &&
        sameSubnet(e.p.ip!, targetIp, e.p.mask!) &&
        sameSubnet(targetIp, e.p.ip!, target.p.mask!),
    );
    if (!egress || target.d.kind !== "pc" || target.d.gateway !== egress.p.ip)
      return fail("No connected route or return gateway.");
    const first = layer2(state, src.endpoint, gateway.endpoint);
    const second = layer2(state, egress.endpoint, target.endpoint);
    if (
      first &&
      second &&
      layer2(state, gateway.endpoint, src.endpoint) &&
      layer2(state, target.endpoint, egress.endpoint)
    )
      path = [...first, ...second];
  } else
    return fail(
      "No connected route. Configure a valid default gateway on the PC.",
    );
  if (!path)
    return fail(
      "No bidirectional path: check cables, shutdown, VLAN membership, trunk allowed/native VLANs and subnet masks.",
    );
  if (learn) {
    // Learn the Ethernet source at ingress, changing source MAC across a routed hop.
    const learnPath = (hops: Hop[], initial: Device) => {
      let sender = initial;
      for (let i = 0; i < hops.length; i++) {
        const h = hops[i],
          d = state.devices[h.device],
          p = d.ports[h.port];
        if (i > 0 && hops[i - 1].device !== h.device) p.rx += 5;
        else p.tx += 5;
        if (d.kind === "router") sender = d;
        if (
          d.kind === "switch" &&
          h.vlan &&
          (i === 0 || hops[i - 1].device !== h.device)
        ) {
          d.macTable = d.macTable.filter(
            (e) => !(e.mac === sender.mac && e.vlan === h.vlan),
          );
          d.macTable.push({ vlan: h.vlan, mac: sender.mac, port: h.port });
        }
      }
    };
    learnPath(path, source);
    learnPath([...path].reverse(), target.d);
  }
  return {
    success: true,
    reason: "Bidirectional reachability verified.",
    path,
  };
}
