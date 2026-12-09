import React from 'react'
import { C, timeline } from '../config'
import { Geo } from '../config/layout'
import { color, font } from '../../../shared/brand/tokens'
import { StationTitle } from '../components/StationTitle'
import { Chip, PC, Router, Switch, VLAN_C, Wire } from '../components/Devices'
import { Packet, Pt } from '../components/DataPacketAnimation'
import { brandEase, clamp } from '../../../shared/motion/motion'

const VB = { w: 800, h: 560 }

/**
 * STATION 03 (official day 3 — التوجيه: Inter-VLAN Routing with SVIs, static and OSPF).
 * A frame leaves VLAN 10, is routed by the L3 switch's SVIs and arrives in VLAN 20 (its colour changes at the
 * router hop). Above, R1 / R2 / DSW1 form OSPF area 0: hellos cross the links, then the adjacencies read FULL.
 */
const Routing: React.FC<{ t: number }> = ({ t }) => {
  const D = timeline.day3
  const r1: Pt = [250, 110], r2: Pt = [550, 110], dsw: Pt = [400, 285], p10: Pt = [240, 470], p20: Pt = [560, 470]
  const area = brandEase(clamp((t - D.ospf) / 0.5))
  const full = (i: number) => D.full + i * 0.08
  const RP = 2.4
  return (
    <svg width="100%" height="100%" viewBox={`0 0 ${VB.w} ${VB.h}`} preserveAspectRatio="xMidYMid meet" style={{ overflow: 'visible' }}>
      {area > 0 && <rect x={130} y={36} width={540 * area} height={310} rx={26} fill="rgba(82,52,183,.08)" stroke="rgba(197,155,239,.45)" strokeDasharray="6 8" strokeWidth={1.5} />}
      <Chip t={t} at={D.ospf + 0.15} x={140} y={36} text="OSPF · AREA 0" anchor="start" />
      <Wire t={t} at={D.svi} a={[dsw[0] - 40, dsw[1] + 30]} b={[p10[0], p10[1] - 24]} c={VLAN_C[10]} />
      <Wire t={t} at={D.svi} a={[dsw[0] + 40, dsw[1] + 30]} b={[p20[0], p20[1] - 24]} c={VLAN_C[20]} />
      <Wire t={t} at={D.ospf} a={r1} b={r2} w={2.4} />
      <Wire t={t} at={D.ospf + 0.05} a={[dsw[0] - 30, dsw[1] - 30]} b={r1} w={2.4} />
      <Wire t={t} at={D.ospf + 0.1} a={[dsw[0] + 30, dsw[1] - 30]} b={r2} w={2.4} />
      {/* OSPF hellos both ways, then FULL */}
      {[[r1, r2], [r2, r1], [[dsw[0] - 30, dsw[1] - 30] as Pt, r1], [r1, [dsw[0] - 30, dsw[1] - 30] as Pt], [[dsw[0] + 30, dsw[1] - 30] as Pt, r2], [r2, [dsw[0] + 30, dsw[1] - 30] as Pt]].map((p, i) => (
        <Packet key={i} t={t} path={p as Pt[]} t0={D.ospf + 0.3 + (i % 2) * 0.12} dur={0.5} r={4.5} color={C.paper} until={D.full + 0.1} />
      ))}
      <Chip t={t} at={full(0)} x={400} y={110} text="FULL" c={C.progressSoft} size={14} />
      <Chip t={t} at={full(1)} x={312} y={196} text="FULL" c={C.progressSoft} size={14} />
      <Chip t={t} at={full(2)} x={488} y={196} text="FULL" c={C.progressSoft} size={14} />
      <Router t={t} at={D.ospf} x={r1[0]} y={r1[1]} label="R1" />
      <Router t={t} at={D.ospf + 0.06} x={r2[0]} y={r2[1]} label="R2" />
      <Switch t={t} at={D.svi} x={dsw[0]} y={dsw[1]} label="DSW1" l3 w={180} />
      <PC t={t} at={D.svi + 0.08} x={p10[0]} y={p10[1]} c={VLAN_C[10]} label="VLAN 10" />
      <PC t={t} at={D.svi + 0.12} x={p20[0]} y={p20[1]} c={VLAN_C[20]} label="VLAN 20" on={t > D.route + 0.62 ? clamp(1 - ((t - D.route - 0.62) % RP) / 1.0) : 0} />
      <Chip t={t} at={D.svi + 0.3} x={dsw[0]} y={dsw[1] + 66} text="SVI 10 · SVI 20" size={13} />
      {/* inter-VLAN: up to the SVI in VLAN 10's colour, down in VLAN 20's */}
      <Packet t={t} path={[[p10[0], p10[1] - 24], [dsw[0] - 40, dsw[1] + 30]]} t0={D.route} dur={0.34} repeat={RP} color={VLAN_C[10]} />
      <Packet t={t} path={[[dsw[0] + 40, dsw[1] + 30], [p20[0], p20[1] - 24]]} t0={D.route + 0.3} dur={0.34} repeat={RP} color={VLAN_C[20]} />
      <text x={400} y={548} textAnchor="middle" fontFamily={font.code} fontSize={15} letterSpacing="0.12em" fill="rgba(197,155,239,.7)" opacity={brandEase(clamp((t - D.route - 0.4) / 0.4))}>INTER-VLAN ROUTING</text>
    </svg>
  )
}

/**
 * STATION 04 (official day 4 — استقرار الشبكة وحمايتها: STP, Root Bridge, PortFast, BPDU Guard).
 * Redundant triangle: SW1 is elected ROOT, the redundant link goes BLOCKING (no loop). An edge port with
 * PortFast + BPDU Guard receives a BPDU from an unauthorised switch and goes err-disabled. No locks, no shields.
 */
const Security: React.FC<{ t: number }> = ({ t }) => {
  const D = timeline.day4
  const s1: Pt = [400, 105], s2: Pt = [200, 300], s3: Pt = [600, 300], pc: Pt = [200, 470], rogue: Pt = [600, 478]
  const blk = brandEase(clamp((t - D.block) / 0.4))
  const err = brandEase(clamp((t - D.guard - 0.4) / 0.3))
  return (
    <svg width="100%" height="100%" viewBox={`0 0 ${VB.w} ${VB.h}`} preserveAspectRatio="xMidYMid meet" style={{ overflow: 'visible' }}>
      <Wire t={t} at={D.tri} a={[s1[0] - 60, s1[1] + 25]} b={[s2[0] + 40, s2[1] - 30]} w={2.4} />
      <Wire t={t} at={D.tri + 0.05} a={[s1[0] + 60, s1[1] + 25]} b={[s3[0] - 40, s3[1] - 30]} w={2.4} />
      {/* the redundant link: forwarding → blocking */}
      {t > D.tri + 0.1 && <line x1={s2[0] + 90} y1={s2[1]} x2={s3[0] - 90} y2={s3[1]} stroke={`rgba(197,155,239,${0.55 - 0.3 * blk})`} strokeWidth={2.4} strokeDasharray={blk > 0.02 ? `${12 - 6 * blk} ${10 * blk}` : undefined} opacity={brandEase(clamp((t - D.tri - 0.1) / 0.4))} />}
      {blk > 0 && <rect x={s3[0] - 102} y={s3[1] - 9} width={18} height={18} rx={4} fill={C.navy} stroke={C.lavender} strokeWidth={1.6} opacity={blk} />}
      <Chip t={t} at={D.block + 0.1} x={400} y={340} text="BLOCKING" size={14} />
      {/* BPDUs from the root */}
      {[[[s1[0] - 60, s1[1] + 25], [s2[0] + 40, s2[1] - 30]], [[s1[0] + 60, s1[1] + 25], [s3[0] - 40, s3[1] - 30]]].map((p, i) => (
        <Packet key={i} t={t} path={p as Pt[]} t0={D.root + 0.1} dur={0.45} r={4.5} color={C.paper} repeat={1.1} until={D.guard + 1.2} />
      ))}
      <Chip t={t} at={D.root} x={400} y={38} text="ROOT BRIDGE" c={C.progressSoft} />
      {/* edge ports */}
      <Wire t={t} at={D.tri + 0.2} a={[s2[0], s2[1] + 30]} b={[pc[0], pc[1] - 24]} />
      <Chip t={t} at={D.guard - 0.1} x={pc[0] + 6} y={390} text="PORTFAST" size={13} />
      {/* the unauthorised switch: its BPDU hits a guarded edge port → err-disabled */}
      {t > D.guard && <line x1={s3[0]} y1={s3[1] + 30} x2={rogue[0]} y2={rogue[1] - 30} stroke={err > 0 ? color.fault : 'rgba(197,155,239,.55)'} strokeWidth={2.4} strokeDasharray={err > 0 ? '3 9' : undefined} opacity={brandEase(clamp((t - D.guard) / 0.25)) * (1 - 0.35 * err)} />}
      <Packet t={t} path={[[rogue[0], rogue[1] - 30], [s3[0], s3[1] + 32]]} t0={D.guard + 0.08} dur={0.34} r={5} color={color.fault} />
      {err > 0 && <circle cx={s3[0]} cy={s3[1] + 40} r={7} fill={color.fault} opacity={err} />}
      <Chip t={t} at={D.guard + 0.45} x={s3[0] + 6} y={392} text="BPDU GUARD · ERR-DISABLED" c={color.fault} size={13} />
      <Switch t={t} at={D.tri} x={s1[0]} y={s1[1]} label="SW1" hl={t > D.root ? 0.6 : 0} />
      <Switch t={t} at={D.tri + 0.06} x={s2[0]} y={s2[1]} label="SW2" />
      <Switch t={t} at={D.tri + 0.12} x={s3[0]} y={s3[1]} label="SW3" />
      <PC t={t} at={D.tri + 0.25} x={pc[0]} y={pc[1]} c={C.lavender} label="HOST" />
      <Switch t={t} at={D.guard} x={rogue[0]} y={rogue[1]} label="SW?" w={130} />
    </svg>
  )
}

/** Day04RoutingSecurity — the two stations of routing (03) and network stability & protection (04) */
export const Day04RoutingSecurity: React.FC<{ t: number; g: Geo; part: 'routing' | 'security' }> = ({ t, g, part }) => {
  const i = part === 'routing' ? 2 : 3, n = timeline.nodes[i], b = g.st[i].box
  return (
    <>
      <StationTitle t={t} g={g} i={i} at={n.active} />
      <div style={{ position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h }}>
        {part === 'routing' ? <Routing t={t} /> : <Security t={t} />}
      </div>
    </>
  )
}
