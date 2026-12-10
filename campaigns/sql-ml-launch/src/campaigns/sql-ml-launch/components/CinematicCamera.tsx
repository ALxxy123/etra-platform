import React, { createContext, useContext } from 'react'
import { AbsoluteFill } from 'remotion'
import type { Geo } from '../config/layout'
import { dof, project, worldTransform, type Cam, type V3 } from '../animations/projection'

type Ctx = { cam: Cam; g: Geo; t: number }
const CamContext = createContext<Ctx | null>(null)
export const useCam = () => useContext(CamContext)!
export const useProject = () => { const { cam, g } = useCam(); return (p: V3) => project(p, cam, g.F, g.W, g.H) }

/** CSS-3D viewport: a real perspective camera; everything inside is placed in world units */
export const CinematicCamera: React.FC<{ cam: Cam; g: Geo; t: number; children: React.ReactNode; overlay?: React.ReactNode }> = ({ cam, g, t, children, overlay }) => (
  <CamContext.Provider value={{ cam, g, t }}>
    <AbsoluteFill style={{ perspective: g.F, perspectiveOrigin: '50% 50%', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: g.W / 2, top: g.H / 2, width: 0, height: 0, transformStyle: 'preserve-3d', transform: worldTransform(cam, g.F) }}>
        {children}
      </div>
    </AbsoluteFill>
    {overlay}
  </CamContext.Provider>
)

/** a flat DOM element placed in the world; gets depth-of-field blur and is culled near/behind the lens */
export const Plane: React.FC<{ p: V3; ry?: number; rx?: number; scale?: number; op?: number; focus?: boolean; deep?: boolean; children: React.ReactNode }> = ({ p, ry = 0, rx = 0, scale = 1, op = 1, focus = true, deep = false, children }) => {
  const { cam, g } = useCam()
  const pr = project(p, cam, g.F, g.W, g.H)
  if (op <= 0.003 || pr.d < 160 || pr.s < 0.012) return null
  const blur = focus && !deep ? dof(pr.d, cam) : 0
  const near = Math.min(1, (pr.d - 160) / 240)   // fade instead of popping when the lens passes through
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, transformStyle: deep ? 'preserve-3d' : 'flat', opacity: deep ? undefined : op * near,
      transform: `translate3d(${p.x}px, ${p.y}px, ${p.z}px) rotateY(${ry}deg) rotateX(${rx}deg) scale(${scale}) translate(-50%, -50%)`,
      filter: blur > 0.35 ? `blur(${blur.toFixed(2)}px)` : undefined }}>
      {deep ? <div style={{ transformStyle: 'preserve-3d', opacity: op * near }}>{children}</div> : children}
    </div>
  )
}
