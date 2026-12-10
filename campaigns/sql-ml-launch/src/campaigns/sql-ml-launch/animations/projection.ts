/**
 * One camera model shared by CSS 3D (the planes: tables, editor) and the SVG overlay (lines, points, the model mesh).
 * CSS: viewport `perspective: F`, world = translateZ(F − dist) rotateX(pitch) rotateY(yaw) translate3d(−target).
 * project() applies exactly the same matrix, so overlay geometry sits on the planes pixel for pixel.
 */
export type V3 = { x: number; y: number; z: number }
export type Cam = { t: V3; dist: number; yaw: number; pitch: number; roll?: number }
export const v3 = (x: number, y: number, z: number): V3 => ({ x, y, z })
export const add3 = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
export const lerp3 = (a: V3, b: V3, k: number): V3 => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k })
const R = Math.PI / 180
export type Proj = { x: number; y: number; s: number; d: number; visible: boolean }
export function project(p: V3, cam: Cam, F: number, W: number, H: number): Proj {
  const vx = p.x - cam.t.x, vy = p.y - cam.t.y, vz = p.z - cam.t.z
  const cy = Math.cos(cam.yaw * R), sy = Math.sin(cam.yaw * R), cp = Math.cos(cam.pitch * R), sp = Math.sin(cam.pitch * R)
  const x1 = vx * cy + vz * sy, z1 = -vx * sy + vz * cy
  const y2 = vy * cp - z1 * sp, z2 = vy * sp + z1 * cp
  const z3 = z2 + F - cam.dist
  const d = F - z3, s = F / Math.max(1, d)
  return { x: W / 2 + x1 * s, y: H / 2 + y2 * s, s, d, visible: d > 80 }
}
export const worldTransform = (cam: Cam, F: number) =>
  `translateZ(${F - cam.dist}px) rotateX(${cam.pitch}deg) rotateY(${cam.yaw}deg) translate3d(${-cam.t.x}px, ${-cam.t.y}px, ${-cam.t.z}px)`
/** depth-of-field: blur in px for something at view depth d when the camera focuses at its target */
export const dof = (d: number, cam: Cam, k = 9) => Math.min(10, (Math.abs(d - cam.dist) / cam.dist) * k)
/** a local point (x right, y down) on a plane placed at p and rotated about Y by ry degrees → world */
export const planePoint = (p: V3, ry: number, x: number, y: number): V3 => ({ x: p.x + x * Math.cos(ry * R), y: p.y + y, z: p.z - x * Math.sin(ry * R) })
