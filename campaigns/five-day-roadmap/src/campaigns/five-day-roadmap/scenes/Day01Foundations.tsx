import React from 'react'
import { C, campaign, timeline } from '../config'
import { Geo } from '../config/layout'
import { BrowserChrome, CROP, LabUI } from '../components/LabUI'
import { StationTitle } from '../components/StationTitle'
import { brandEase, clamp } from '../../../shared/motion/motion'
import { IPSubnetting } from './Day02IPSubnetting'

/**
 * STATION 01 (official day 1 — أساسيات الشبكات وعناوين IP).
 * The real ETRA lab in a browser window (Cisco IOL, «show ip interface brief»), then — further down the same
 * station — the addressing idea it teaches: 192.168.1.0/24 split into four /26 subnets (see Day02IPSubnetting).
 */
export const Day01Foundations: React.FC<{ t: number; g: Geo }> = ({ t, g }) => {
  const n = timeline.nodes[0], S = g.st[0], b = S.box
  const chrome = Math.round(b.w * 0.056)
  const k = b.w / CROP.w
  const a = brandEase(clamp((t - (n.active + 0.05)) / 0.6))
  return (
    <>
      <StationTitle t={t} g={g} i={0} at={n.active - 0.05} />
      {a > 0 && (
        <div style={{ position: 'absolute', left: b.x, top: b.y, width: b.w, height: chrome + CROP.h * k, transform: `translateY(${(1 - a) * 60}px) scale(${0.96 + 0.04 * a})`, transformOrigin: '50% 0%', opacity: a,
          borderRadius: 16, overflow: 'hidden', background: '#fff', boxShadow: '0 40px 90px rgba(0,0,0,.55), 0 0 0 1px rgba(197,155,239,.25)' }}>
          <BrowserChrome w={b.w} chrome={chrome} url={campaign.labUrl} />
          <div style={{ position: 'absolute', left: 0, top: chrome, width: b.w, height: CROP.h * k, overflow: 'hidden' }}>
            <div style={{ position: 'absolute', left: 0, top: 0, transform: `scale(${k})`, transformOrigin: '0 0', width: CROP.w, height: CROP.h }}>
              <LabUI t={t} />
            </div>
          </div>
        </div>
      )}
      {S.box2 && <IPSubnetting t={t} g={g} box={S.box2} />}
    </>
  )
}
