/**
 * Synthetic, illustrative data made for the ad — no learner or customer data.
 * The query result below is the real result of QUERY over these exact rows (checked by scripts/check-sql.py on SQLite),
 * so everything the viewer can read on screen is consistent.
 */
import { hash } from '../../../shared/motion/motion'

export type Table = { name: string; cols: string[]; widths: number[]; rows: (string | null)[][] }

export const customers: Table = {
  name: 'customers', cols: ['customer_id', 'city'], widths: [156, 128],
  rows: [['101', 'الرياض'], ['102', 'جدة'], ['103', 'الدمام'], ['104', 'الرياض'], ['105', null], ['106', 'الخبر']],
}
export const orders: Table = {
  name: 'orders', cols: ['order_id', 'customer_id', 'product_id', 'amount'], widths: [118, 148, 136, 112],
  rows: [
    ['5001', '101', 'P01', '120'], ['5002', '103', 'P03', '85'], ['5003', '101', 'P02', '240'],
    ['5004', '102', 'P01', '60'], ['5005', '105', 'P04', '150'], ['5006', '103', 'P02', '95'],
    ['5007', '104', 'P05', '300'], ['5008', '101', 'P03', '90'], ['5009', '105', 'P01', '45'],
  ],
}
export const products: Table = {
  name: 'products', cols: ['product_id', 'category'], widths: [140, 132],
  rows: [['P01', 'كتب'], ['P02', 'إلكترونيات'], ['P03', 'منزل'], ['P04', 'رياضة'], ['P05', 'أزياء']],
}
/** the hero cell of scene 01: orders row 5005, column customer_id */
export const HERO = { row: 4, col: 1 }

export const QUERY = [
  'SELECT c.customer_id, c.city,',
  '       COUNT(o.order_id) AS n_orders,',
  '       SUM(o.amount)     AS total',
  'FROM customers c',
  'JOIN orders o',
  '  ON o.customer_id = c.customer_id',
  'GROUP BY c.customer_id, c.city;',
]
export const KEYWORDS = ['SELECT', 'COUNT', 'SUM', 'AS', 'FROM', 'JOIN', 'ON', 'GROUP', 'BY']

/** result of QUERY (INNER JOIN: customer 106 has no orders, so it is not in the result) */
export const result: Table = {
  name: 'result', cols: ['customer_id', 'city', 'n_orders', 'total'], widths: [150, 128, 120, 104],
  rows: [['101', 'الرياض', '3', '450'], ['102', 'جدة', '1', '60'], ['103', 'الدمام', '2', '180'], ['104', 'الرياض', '1', '300'], ['105', null, '2', '195']],
}
/** cleaning: the one missing city is filled; feature engineering: avg_order = total / n_orders */
export const CLEAN_FILL = 'غير محدد'
export const FEATURE = { col: 'avg_order', width: 120, formula: 'avg_order = total / n_orders', values: ['150', '60', '90', '300', '97.5'] }
export const NULL_ROW = 4

/** the prepared dataset as points in feature space (the 5 rows above + more synthetic rows of the same shape) */
export type Pt = { x: number; y: number; z: number; test: boolean; seed: number; real: boolean }
const N = 150
export const cloud: Pt[] = (() => {
  const pts: Pt[] = []
  const real = result.rows.map((r, i) => ({ n: Number(r[2]), avg: Number(FEATURE.values[i]) }))
  for (let i = 0; i < N; i++) {
    const isReal = i < real.length
    const n = isReal ? real[i].n : 1 + Math.floor(hash(i * 3.1 + 1) * 6)
    const avg = isReal ? real[i].avg : 40 + 280 * Math.pow(hash(i * 7.7 + 2), 1.25)
    const noise = isReal ? 0 : (hash(i * 5.3 + 9) - 0.5) * 0.22
    const total = n * avg * (1 + noise)
    pts.push({ x: (n - 3.5 + (isReal ? 0 : (hash(i * 2.2 + 5) - 0.5) * 0.7)) * 120, z: (avg - 180) * 2.1, y: -tgt(n, avg) - (total - n * avg) * 0.18, test: !isReal && hash(i * 9.1 + 4) < 0.2, seed: i, real: isReal })
  }
  return pts
})()
/** the learned function (a smooth fit of the cloud) — height in world units over the feature plane */
export function tgt(n: number, avg: number) { return Math.sqrt(n * avg) * 13 - 200 }
