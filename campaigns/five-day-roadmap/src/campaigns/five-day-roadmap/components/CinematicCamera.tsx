import React from 'react'
import { Cam } from '../animations/camera'
import { Geo } from '../config/layout'

/**
 * CinematicCamera — one continuous camera over the roadmap world (no cuts, no transitions): everything inside is
 * placed in world coordinates; the camera's (x, y, zoom) comes from animations/camera.ts.
 */
export const CinematicCamera: React.FC<{ cam: Cam; g: Geo; opacity?: number; children: React.ReactNode }> = ({ cam, g, opacity = 1, children }) => (
  <div style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity,
    transform: `translate(${g.W / 2}px, ${g.FY}px) scale(${cam.z}) translate(${-cam.x}px, ${-cam.y}px)`, transformOrigin: '0 0' }}>
    {children}
  </div>
)
