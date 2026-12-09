import React from 'react'
import { C, timeline } from '../config'
import { Geo } from '../config/layout'
import { font } from '../../../shared/brand/tokens'
import { StationTitle } from '../components/StationTitle'
import { Chip, PC, Switch, VLAN_C, Wire } from '../components/Devices'
import { Packet, Pt } from '../components/DataPacketAnimation'
import { brandEase, clamp } from '../../../shared/motion/motion'

/**
 * STATION 02 (official day 2 — تقسيم الشبكة: VLANs, Access/Trunk, 802.1Q, isolation).
 * Two access switches, three VLANs each, one 802.1Q trunk drawn as three tagged lanes. A frame from VLAN 10 crosses
 * the trunk tagged «10» and reaches ONLY the VLAN 10 host on the far switch — the other VLANs stay dark (isolation,
 * no inter-VLAN traffic without routing; routing is station 03).
 */
export const VB = { w: 800, h: 560 }
export const Day03VLAN: React.FC<{ t: number; g: Geo }> = ({ t, g }) => {
  const n = timeline.nodes[1], D = timeline.day2, b = g.st[1].box
  const sw1: Pt = [220, 190], sw2: Pt = [580, 190]
  const pcs = [10, 20, 30].map((v, i) => ({ v, a: [110 + i * 110, 430] as Pt, b: [470 + i * 110, 430] as Pt }))
  const lane = (i: number) => 190 - 10 + i * 10
  const tr = brandEase(clamp((t - D.trunk) / 0.5))
  // the tagged frame: PC10 (sw1) → sw1 → trunk lane 10 → sw2 → PC10 (sw2); repeats calmly while on screen
  const path: Pt[] = [[110, 408], [110, 300], [sw1[0] - 20, 222], [sw1[0] + 85, lane(0)], [sw2[0] - 85, lane(0)], [sw2[0] - 20, 222], [470, 300], [470, 408]]
  const P0 = D.packet, DUR = 0.95, REP = 2.6
  const ports = (side: 0 | 1) => [VLAN_C[10], VLAN_C[10], VLAN_C[20], VLAN_C[20], VLAN_C[30], VLAN_C[30], C.lavender, null].map((c, i) => (t > D.vlans + (i < 6 ? 0.1 : 0.6) ? c : null))
  return (
    <>
      <StationTitle t={t} g={g} i={1} at={n.active} />
      <svg style={{ position: 'absolute', left: b.x, top: b.y, overflow: 'visible' }} width={b.w} height={b.h} viewBox={`0 0 ${VB.w} ${VB.h}`} preserveAspectRatio="xMidYMid meet">
        {/* VLAN zones under each switch */}
        {pcs.map(({ v, a: pa, b: pb }, i) => {
          const z = brandEase(clamp((t - D.vlans - i * 0.08) / 0.4))
          return (
            <g key={v} opacity={z}>
              {[pa, pb].map((p, j) => <rect key={j} x={p[0] - 50} y={p[1] - 40} width={100} height={112} rx={14} fill={VLAN_C[v]} fillOpacity={0.07} stroke={VLAN_C[v]} strokeOpacity={0.35} strokeDasharray="4 6" />)}
            </g>
          )
        })}
        {pcs.map(({ v, a: pa, b: pb }, i) => (
          <g key={v}>
            <Wire t={t} at={D.vlans + i * 0.08} a={[pa[0], pa[1] - 24]} b={[sw1[0] - 60 + i * 60, sw1[1] + 30]} c={VLAN_C[v]} w={2} op={0.8} />
            <Wire t={t} at={D.vlans + i * 0.08} a={[pb[0], pb[1] - 24]} b={[sw2[0] - 60 + i * 60, sw2[1] + 30]} c={VLAN_C[v]} w={2} op={0.8} />
          </g>
        ))}
        {/* 802.1Q trunk: three tagged lanes in one link */}
        {tr > 0 && (
          <g>
            <rect x={sw1[0] + 85} y={lane(0) - 9} width={(sw2[0] - sw1[0] - 170) * tr} height={38} rx={10} fill="rgba(82,52,183,.18)" stroke="rgba(197,155,239,.5)" strokeWidth={1.4} />
            {[10, 20, 30].map((v, i) => <line key={v} x1={sw1[0] + 92} x2={sw1[0] + 92 + (sw2[0] - sw1[0] - 184) * tr} y1={lane(i)} y2={lane(i)} stroke={VLAN_C[v]} strokeWidth={2.2} opacity={0.9} />)}
          </g>
        )}
        <Chip t={t} at={D.trunk + 0.25} x={400} y={128} text="802.1Q TRUNK" />
        <Switch t={t} at={D.switches} x={sw1[0]} y={sw1[1]} label="SW1" ports={ports(0)} />
        <Switch t={t} at={D.switches + 0.08} x={sw2[0]} y={sw2[1]} label="SW2" ports={ports(1)} />
        {pcs.map(({ v, a: pa, b: pb }, i) => {
          const lit = v === 10 && t > P0 + DUR * 0.9 ? clamp(1 - ((t - P0 - DUR * 0.9) % REP) / 1.2) : 0
          return (
            <g key={v}>
              <PC t={t} at={D.vlans + i * 0.08} x={pa[0]} y={pa[1]} c={VLAN_C[v]} label={`VLAN ${v}`} on={v === 10 && t > P0 && ((t - P0) % REP) < 0.3 ? 1 : 0} />
              <PC t={t} at={D.vlans + 0.05 + i * 0.08} x={pb[0]} y={pb[1]} c={VLAN_C[v]} label={`VLAN ${v}`} on={lit} dim={v !== 10 && t > P0 ? 1 : 0} />
            </g>
          )
        })}
        <Packet t={t} path={path} t0={P0} dur={DUR} repeat={REP} color={VLAN_C[10]} tag="10" tagRange={[0.36, 0.64]} />
        {/* isolation statement, mono, quiet */}
        <text x={400} y={548} textAnchor="middle" fontFamily={font.code} fontSize={15} letterSpacing="0.12em" fill="rgba(197,155,239,.7)" opacity={brandEase(clamp((t - D.packet - 0.6) / 0.4))}>NO INTER-VLAN TRAFFIC WITHOUT ROUTING</text>
      </svg>
    </>
  )
}
