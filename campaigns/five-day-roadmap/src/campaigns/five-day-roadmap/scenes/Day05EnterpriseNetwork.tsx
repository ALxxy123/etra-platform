import React from 'react'
import { timeline } from '../config'
import { Geo } from '../config/layout'
import { StationTitle } from '../components/StationTitle'
import { NetworkTopology3D } from '../components/NetworkTopology3D'
import { Chip } from '../components/Devices'
import { C } from '../config'

/**
 * STATION 05 (official day 5 — مشروع شبكة مؤسسات متكامل · Three-Tier Architecture).
 * Everything learnt converges: the network is assembled tier by tier on «تجمع كل اللي تعلّمته», hosts and traffic
 * arrive on «وتبني شبكة مؤسسات», and on «متكاملة» a completion wave runs core → access while the fifth node completes.
 */
export const VIEW5 = { x: -420, y: -640, w: 840, h: 900 }
export const Day05EnterpriseNetwork: React.FC<{ t: number; g: Geo }> = ({ t, g }) => {
  const n = timeline.nodes[4], D = timeline.day5, b = g.st[4].box
  return (
    <>
      <StationTitle t={t} g={g} i={4} at={D.title} />
      <svg style={{ position: 'absolute', left: b.x, top: b.y, overflow: 'visible' }} width={b.w} height={b.h} viewBox={`${VIEW5.x} ${VIEW5.y} ${VIEW5.w} ${VIEW5.h}`} preserveAspectRatio="xMidYMid meet">
        <NetworkTopology3D t={t} b={D} />
        <Chip t={t} at={D.complete + 0.15} x={0} y={VIEW5.y + VIEW5.h - 18} text="THREE-TIER ARCHITECTURE · 12 HOSTS · VLAN 10/20/30" c={C.progressSoft} size={14} />
      </svg>
    </>
  )
}
