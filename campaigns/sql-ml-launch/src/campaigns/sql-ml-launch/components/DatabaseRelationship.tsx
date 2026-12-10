import React from 'react'
import { C, timeline } from '../config'
import { customers, orders, products } from '../config/dataset'
import { HEAD, tableGeom } from '../animations/tableGeom'
import { planePoint } from '../animations/projection'
import { clamp, inOut } from '../../../shared/motion/motion'
import { useCam, useProject } from './CinematicCamera'

/** foreign keys drawn between the floating tables: orders.customer_id → customers, orders.product_id → products */
export const DatabaseRelationship: React.FC<{ fade: number }> = ({ fade }) => {
  const { t, g } = useCam(); const P = useProject(); const S = timeline.s2
  const A = g.A
  const head = (tb: typeof orders, c: number) => { const gg = tableGeom(tb); return { x: gg.colX(c) + gg.widths[c] / 2 - gg.w / 2, y: -gg.h / 2 + HEAD / 2 } }
  const links = [
    { a: planePoint(A.orders.p, A.orders.ry, head(orders, 1).x, head(orders, 1).y), b: planePoint(A.customers.p, A.customers.ry, head(customers, 0).x, head(customers, 0).y), join: true },
    { a: planePoint(A.orders.p, A.orders.ry, head(orders, 2).x, head(orders, 2).y), b: planePoint(A.products.p, A.products.ry, head(products, 0).x, head(products, 0).y), join: false },
  ]
  const draw = inOut(clamp((t - S.rel) / 0.8))
  const run = clamp((t - S.run) / 0.4)
  if (draw <= 0 || fade <= 0) return null
  return (
    <g opacity={fade}>
      {links.map((l, i) => {
        const a = P(l.a), b = P(l.b)
        if (!a.visible || !b.visible) return null
        const mx = (a.x + b.x) / 2, lift = -Math.abs(b.x - a.x) * 0.18 - 60
        const d = `M ${a.x} ${a.y} C ${a.x} ${a.y + lift}, ${b.x} ${b.y + lift}, ${b.x} ${b.y}`
        const len = Math.hypot(b.x - a.x, b.y - a.y) * 1.4 + 200
        const col = l.join ? C.greenSoft : C.lavender
        const op = l.join ? 0.55 + 0.45 * run : 0.55 * (1 - 0.6 * run)
        const k = ((t - S.rel) * 0.7) % 1
        return (
          <g key={i} opacity={op}>
            <path d={d} fill="none" stroke={col} strokeWidth={l.join ? 2 + run : 1.6} strokeDasharray={`${len * draw} ${len}`} strokeLinecap="round" />
            <circle cx={a.x} cy={a.y} r={4} fill={col} /><circle cx={b.x} cy={b.y} r={4} fill={col} />
            {draw >= 1 && (() => { const q = k, x = (1 - q) ** 3 * a.x + 3 * (1 - q) ** 2 * q * a.x + 3 * (1 - q) * q * q * b.x + q ** 3 * b.x,
              y = (1 - q) ** 3 * a.y + 3 * (1 - q) ** 2 * q * (a.y + lift) + 3 * (1 - q) * q * q * (b.y + lift) + q ** 3 * b.y
              return <circle cx={x} cy={y} r={3.2} fill="#fff" opacity={0.9} /> })()}
            {i === 0 && <text x={mx} y={Math.min(a.y, b.y) + lift * 0.75 - 10} fill={col} fontFamily="JetBrains Mono" fontSize={15} letterSpacing="1.5" textAnchor="middle" opacity={draw}>customer_id</text>}
          </g>
        )
      })}
    </g>
  )
}
