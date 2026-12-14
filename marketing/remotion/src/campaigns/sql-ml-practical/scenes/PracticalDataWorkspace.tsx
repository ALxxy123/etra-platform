import React from 'react';
import { useCurrentFrame, interpolate } from 'remotion';
import { brand, pipeline } from '../config/campaign';
import { B } from '../animations/beats';
import { AR, MONO } from '../../../shared/brand/fonts';
import { EASE_IN_OUT, EASE_OUT, EASE_SETTLE, mix, prog, track } from '../../../shared/motion';
import { Chip, Col, Connector, DataTable, Panel, PanelIcon, highlightSQL, roundedPath, ui } from '../components/ui';

/**
 * PracticalDataWorkspace — ONE continuous product-film stage (1000×1000 design units)
 * driven by the global frame. Objects are never cut: they rearrange, morph and hand over.
 *   S1  dataset.csv card → splits into 3 scattered tables
 *   P1  tables align, relationship draws, SQL is written line-by-line, query runs, result assembles
 *   P2  result becomes the dataset: NULL cleaning, recency analysis, feature + target columns
 *   P3  dataset → train/test split → training curve → evaluation → feature weights
 *   P4  everything folds into one project pipeline that ends in a prediction
 * All numbers come from data/pipeline.json (synthetic data, real SQL + real model run).
 */

type R = { x: number; y: number; w: number; h: number };
const lerpRect = (a: R, b: R, t: number): R => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), w: mix(a.w, b.w, t), h: mix(a.h, b.h, t) });

const T = pipeline.tables;
const D = pipeline.dataset.rows;
const M = pipeline.model;

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ''));
const pct = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`;

/* --------------------------------- S1 --------------------------------- */
const CARD: R = { x: 110, y: 250, w: 780, h: 480 };

const CsvCard: React.FC<{ f: number }> = ({ f }) => {
  const inT = prog(f, B.cardIn, 40, EASE_SETTLE);
  const outT = prog(f, B.split - 4, 20, EASE_IN_OUT);
  if (outT >= 1) return null;
  const doubt = prog(f, B.readyDoubt, 30);
  const rows = [
    ['1001', 'Riyadh', '3', '495'],
    ['1002', 'Jeddah', '2', '105'],
    ['1004', 'Dammam', '3', '335'],
    ['1005', 'Riyadh', '1', '60'],
    ['1006', 'Abha', '4', '540'],
  ];
  return (
    <div style={{ opacity: inT * (1 - outT), translate: `0px ${mix(24, 0, inT)}px`, scale: String(mix(1, 1.04, outT)) }}>
      <Panel
        {...CARD}
        title="dataset.csv"
        icon="table"
        meta={
          <div style={{ position: 'relative' }}>
            <Chip tone="green" size={17} style={{ opacity: prog(f, B.readyChip - 30, 30) * (1 - doubt) }}>
              جاهز ✓
            </Chip>
            <Chip tone="amber" size={17} style={{ position: 'absolute', right: 0, top: 0, opacity: doubt }}>
              مو دايم
            </Chip>
          </div>
        }
      >
        <div style={{ direction: 'ltr', fontFamily: MONO, padding: '14px 40px', color: brand.ink }}>
          {rows.map((r, i) => (
            <div
              key={i}
              style={{
                display: 'flex',
                height: 70,
                alignItems: 'center',
                borderBottom: `1px solid ${ui.line}`,
                fontSize: 27,
                opacity: prog(f, B.cardIn + 14 + i * 7, 26),
              }}
            >
              {r.map((c, j) => (
                <div key={j} style={{ width: [150, 230, 140, 150][j], color: j === 0 ? ui.textMuted : brand.ink, textAlign: j > 1 ? 'right' : 'left' }}>
                  {c}
                </div>
              ))}
            </div>
          ))}
          {/* "ready" sheen that fades into doubt */}
        </div>
      </Panel>
    </div>
  );
};

/* ------------------------------ tables -------------------------------- */
type TableSpec = {
  title: string;
  from: R; // slice of the csv card it emerges from
  s1: R & { rot: number };
  p1?: R;
};

const custCols = (t: number): Col[] => [
  { key: 'customer_id', w: mix(150, 130, t) },
  { key: 'city', w: mix(120, 100, t) },
  { key: 'signup_date', w: mix(150, 120, t) },
];
const prodCols: Col[] = [
  { key: 'product_id', w: 140 },
  { key: 'category', w: 150, align: 'left' },
  { key: 'price', w: 90, align: 'right' },
];
const orderCols = (t: number): Col[] => [
  { key: 'order_id', w: mix(110, 96, t) },
  { key: 'customer_id', w: mix(140, 130, t) },
  { key: 'product_id', w: mix(130, 0, t) },
  { key: 'order_date', w: mix(150, 128, t) },
  { key: 'total_amount', w: mix(150, 132, t), align: 'right' },
];

/** customer index (0..3) of each visible order row */
const orderCustomer = T.orders.rows.map((r) => T.customers.rows.findIndex((c) => c[0] === r[1]));

/* --------------------------- result / dataset ------------------------- */
const dsRows = D.map((r, i) => [
  r.customer_id,
  pipeline.queryResult.rows[i][1] as string | null, // raw city (NULL for 1003)
  r.order_count,
  fmt(r.total_spent),
  fmt(r.avg_order),
  pipeline.queryResult.rows[i][4] as string, // last_order
  r.returned_30d,
]);

/* -------------------------------- main -------------------------------- */
export const PracticalDataWorkspace: React.FC = () => {
  const f = useCurrentFrame();

  // camera — calm, continuous; pushes in on the editor while SQL is written
  const camScale = track(f, [
    [0, 1.07],
    [250, 1.0],
    [440, 1.0],
    [500, 1.08],
    [580, 1.08],
    [640, 1.0],
    [1503, 1.0],
    [1560, 1.03],
    [1700, 1.0],
  ]);
  const camY = track(f, [
    [440, 0],
    [500, -90],
    [580, -90],
    [640, 0],
  ]);

  // stage fade into Scene 03
  const stageOut = prog(f, B.stageOut, 30, EASE_IN_OUT);

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        transformOrigin: '500px 500px',
        transform: `translate(0px, ${camY}px) scale(${camScale * mix(1, 0.96, stageOut)})`,
        opacity: 1 - stageOut,
      }}
    >
      {f < B.p2 + 60 && <TablesAndQuery f={f} />}
      {f >= B.p1 + 200 && f < B.p4 + 60 && <DatasetAndModel f={f} />}
      {f >= B.p4 - 10 && <ProjectPipeline f={f} />}
      <CsvCard f={f} />
    </div>
  );
};

/* ============================ S1 + P1 ================================= */
const TablesAndQuery: React.FC<{ f: number }> = ({ f }) => {
  const split = prog(f, B.split, 70, EASE_SETTLE);
  const arrange = prog(f, B.arrange, 56, EASE_IN_OUT);
  const exitP2 = prog(f, B.toDataset, 40, EASE_IN_OUT);
  if (f < B.split) return null;

  // customers
  const cRowH = mix(44, 34, arrange);
  const cFont = mix(19, 16, arrange);
  const cS1: R = { x: 40, y: 120, w: 450, h: 54 + 38 + 4 * 44 };
  const cP1: R = { x: 20, y: 20, w: 378, h: 54 + 34 + 4 * 34 };
  const cFrom: R = { x: CARD.x, y: CARD.y, w: CARD.w / 2, h: CARD.h / 2 };
  const cR = arrange > 0 ? lerpRect(cS1, cP1, arrange) : lerpRect(cFrom, cS1, split);
  const cRot = mix(mix(0, -1.6, split), 0, arrange);

  // products (not used by the query → steps aside)
  const pS1: R = { x: 560, y: 70, w: 408, h: 54 + 38 + 4 * 44 };
  const pFrom: R = { x: CARD.x + CARD.w / 2, y: CARD.y, w: CARD.w / 2, h: CARD.h / 2 };
  const pR = lerpRect(pFrom, pS1, split);
  const pOut = prog(f, B.arrange, 40, EASE_IN_OUT);

  // orders
  const oRowH = mix(40, 34, arrange);
  const oS1: R = { x: 146, y: 472, w: 708, h: 54 + 38 + 9 * 40 };
  const oP1: R = { x: 450, y: 20, w: 514, h: 54 + 34 + 9 * 34 };
  const oFrom: R = { x: CARD.x, y: CARD.y + CARD.h / 2, w: CARD.w, h: CARD.h / 2 };
  const oR = arrange > 0 ? lerpRect(oS1, oP1, arrange) : lerpRect(oFrom, oS1, split);
  const oRot = mix(mix(0, 1.1, split), 0, arrange);

  // relationship (customers.customer_id → orders.customer_id), drawn on «تفهم العلاقات»
  const rel = prog(f, B.relation, 44, EASE_IN_OUT);
  const relGlow = prog(f, B.relation, 20);
  const cColX = cP1.x + 14 + 65;
  const oColX = oP1.x + 14 + 96 + 65;
  const relPath = roundedPath(
    [
      [cColX, cP1.y + cP1.h],
      [cColX, 448],
      [oColX, 448],
      [oColX, oP1.y + oP1.h],
    ],
    18,
  );

  // per-order highlight as each result row lands
  const rowLand = (r: number) => B.resultIn + 16 + r * B.resultRowStep;
  const orderHL = (i: number) => {
    const cust = orderCustomer[i];
    const t = prog(f, rowLand(cust), 14) - 0.6 * prog(f, rowLand(cust) + 18, 30);
    return Math.max(0, t);
  };

  const groupOpacity = 1 - exitP2;
  const tint = 'rgba(82,52,183,0.10)';

  return (
    <div style={{ position: 'absolute', inset: 0, opacity: groupOpacity, translate: `0px ${-40 * exitP2}px` }}>
      {/* customers */}
      <div style={{ position: 'absolute', inset: 0, rotate: `${cRot}deg`, transformOrigin: `${cR.x + cR.w / 2}px ${cR.y + cR.h / 2}px`, opacity: prog(f, B.split + 8, 26) }}>
        <Panel {...cR} title="customers" headerH={54} meta={<Meta>1,200 rows</Meta>}>
          <DataTable
            cols={custCols(arrange)}
            rows={T.customers.rows as Array<Array<string | number | null>>}
            rowH={cRowH}
            font={cFont}
            headH={mix(38, 34, arrange)}
            rowReveal={(r) => prog(f, B.split + 26 + r * 6, 24)}
            cell={(r, c) => (c === 0 && relGlow > 0 && f < B.toDataset ? { bg: tint, color: brand.primary, weight: 700 } : undefined)}
          />
        </Panel>
      </div>

      {/* products */}
      {pOut < 1 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            rotate: `${mix(0, 1.4, split)}deg`,
            transformOrigin: `${pR.x + pR.w / 2}px ${pR.y + pR.h / 2}px`,
            opacity: prog(f, B.split + 8, 26) * (1 - pOut),
            translate: `${60 * pOut}px 0px`,
          }}
        >
          <Panel {...pR} title="products" meta={<Meta>6 rows</Meta>}>
            <DataTable cols={prodCols} rows={T.products.rows as Array<Array<string | number | null>>} rowH={44} font={19} rowReveal={(r) => prog(f, B.split + 32 + r * 6, 24)} />
          </Panel>
        </div>
      )}

      {/* orders */}
      <div style={{ position: 'absolute', inset: 0, rotate: `${oRot}deg`, transformOrigin: `${oR.x + oR.w / 2}px ${oR.y + oR.h / 2}px`, opacity: prog(f, B.split + 8, 26) }}>
        <Panel {...oR} title="orders" meta={<Meta>2,988 rows</Meta>}>
          <DataTable
            cols={orderCols(arrange)}
            colReveal={(c) => (c === 2 ? 1 - arrange : 1)}
            rows={T.orders.rows as Array<Array<string | number | null>>}
            rowH={oRowH}
            font={mix(18, 16, arrange)}
            headH={mix(38, 34, arrange)}
            rowReveal={(r) => prog(f, B.split + 38 + r * 5, 24)}
            cell={(r, c) => {
              const hl = orderHL(r);
              if (c === 1 && relGlow > 0) return { bg: hl > 0.05 ? `rgba(82,52,183,${0.1 + 0.18 * hl})` : tint, color: brand.primary, weight: 700 };
              if (hl > 0.02) return { bg: `rgba(158,89,205,${0.16 * hl})` };
              return undefined;
            }}
          />
        </Panel>
      </div>

      {/* relationship */}
      {f >= B.relation && (
        <>
          <Connector d={relPath.d} length={relPath.length} progress={rel} width={3} />
          <Dot x={cColX} y={cP1.y + cP1.h} t={relGlow} />
          <Dot x={oColX} y={oP1.y + oP1.h} t={prog(f, B.relation + 34, 14)} />
          <div
            style={{
              position: 'absolute',
              left: (cColX + oColX) / 2 - 120,
              top: 448 - 19,
              width: 240,
              display: 'flex',
              justifyContent: 'center',
              opacity: prog(f, B.relation + 20, 24),
            }}
          >
            <Chip tone="violet" mono size={17} style={{ boxShadow: ui.shadowSoft, background: '#fff' }}>
              customer_id · 1 → N
            </Chip>
          </div>
        </>
      )}

      {f >= B.editorIn && <SqlEditor f={f} />}
      {f >= B.resultIn - 10 && f < B.toDataset && <ResultPanelP1 f={f} />}
    </div>
  );
};

const Meta: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ fontFamily: MONO, fontSize: 15, color: ui.textMuted, whiteSpace: 'nowrap' }}>{children}</div>
);

const Dot: React.FC<{ x: number; y: number; t: number; color?: string }> = ({ x, y, t, color = brand.primary }) => (
  <div
    style={{
      position: 'absolute',
      left: x - 6,
      top: y - 6,
      width: 12,
      height: 12,
      borderRadius: 6,
      background: '#fff',
      border: `3px solid ${color}`,
      boxSizing: 'border-box',
      opacity: t,
      scale: String(mix(0.4, 1, t)),
    }}
  />
);

/* ------------------------------ SQL editor ---------------------------- */
const EDITOR: R = { x: 20, y: 466, w: 960, h: 526 };
const SQL = pipeline.sql;

const SqlEditor: React.FC<{ f: number }> = ({ f }) => {
  const inT = prog(f, B.editorIn, 40, EASE_SETTLE);
  const col = prog(f, B.collapse, 40, EASE_IN_OUT);
  const h = mix(EDITOR.h, 64, col);
  const press = prog(f, B.run, 6) - prog(f, B.run + 8, 12);
  const ran = prog(f, B.run + 10, 20);

  // focus states (line indices): ON=6 · JOIN block 4..6 · GROUP BY=8
  const focus = (i: number): number => {
    const rel = prog(f, B.relation, 16) * (1 - prog(f, B.joinFocus, 16));
    const join = prog(f, B.joinFocus, 16) * (1 - prog(f, B.groupFocus, 16));
    const grp = prog(f, B.groupFocus, 16) * (1 - prog(f, B.run, 14));
    if (i === 6) return Math.max(rel, join);
    if (i === 4 || i === 5) return join;
    if (i === 8) return grp;
    return 0;
  };
  const anyFocus = Math.max(
    prog(f, B.relation, 16) * (1 - prog(f, B.run, 14)),
    0,
  );

  return (
    <div style={{ opacity: inT, translate: `0px ${mix(40, 0, inT)}px` }}>
      <Panel
        x={EDITOR.x}
        y={EDITOR.y}
        w={EDITOR.w}
        h={h}
        title="query.sql"
        icon="code"
        headerH={64}
        meta={
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <Chip tone="green" mono size={16} style={{ opacity: ran }}>
              ✓ 975 rows
            </Chip>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 16px',
                borderRadius: brand.radiusButton,
                background: f >= B.run ? brand.primary : brand.tagPurple,
                color: f >= B.run ? '#fff' : brand.primary,
                fontFamily: MONO,
                fontWeight: 800,
                fontSize: 17,
                scale: String(1 - 0.07 * press),
                boxShadow: f >= B.run ? '0 8px 20px -8px rgba(82,52,183,0.6)' : 'none',
              }}
            >
              <svg width={12} height={14} viewBox="0 0 12 14">
                <path d="M1 1l10 6-10 6z" fill="currentColor" />
              </svg>
              Run
            </div>
          </div>
        }
      >
        <div style={{ direction: 'ltr', padding: '18px 0', fontFamily: MONO, opacity: 1 - col }}>
          {SQL.map((line, i) => {
            const t0 = B.typeStart + i * B.typeStep;
            const rv = prog(f, t0, 18, EASE_OUT);
            const fo = focus(i);
            const dim = anyFocus * (fo > 0.01 ? 1 : 0.5);
            const typingNow = f >= t0 && f < t0 + B.typeStep && i < SQL.length;
            return (
              <div key={i} style={{ display: 'flex', height: 47, alignItems: 'center', position: 'relative' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: 64,
                    right: 16,
                    top: 3,
                    bottom: 3,
                    borderRadius: 10,
                    background: `rgba(82,52,183,${0.09 * fo})`,
                    boxShadow: fo > 0.01 ? `inset 3px 0 0 rgba(82,52,183,${fo})` : undefined,
                  }}
                />
                <div style={{ width: 56, textAlign: 'right', fontSize: 18, color: '#B9B4CB', paddingRight: 8, opacity: rv }}>{i + 1}</div>
                <div
                  style={{
                    position: 'relative',
                    paddingLeft: 22,
                    fontSize: 25,
                    whiteSpace: 'pre',
                    clipPath: `inset(0 ${(1 - rv) * 100}% 0 0)`,
                    opacity: anyFocus > 0 ? 1 - (anyFocus - dim) * 0.9 : 1,
                  }}
                >
                  {highlightSQL(line)}
                  {typingNow && <span style={{ display: 'inline-block', width: 3, height: 28, background: brand.primary, marginLeft: 3, translate: '0 5px' }} />}
                </div>
              </div>
            );
          })}
        </div>
      </Panel>
    </div>
  );
};

/* ------------------------- P1 result → P2 dataset --------------------- */
const RES_P1: R = { x: 20, y: 556, w: 960, h: 54 + 40 + 4 * 52 + 46 };

const ResultPanelP1: React.FC<{ f: number }> = ({ f }) => {
  // In P1 the result panel lives here; at B.toDataset the DatasetAndModel layer takes over
  // at exactly the same rect (hand-over without a cut).
  const inT = prog(f, B.resultIn - 10, 36, EASE_SETTLE);
  return (
    <div style={{ opacity: inT, translate: `0px ${mix(30, 0, inT)}px` }}>
      <DatasetPanel f={f} rect={RES_P1} />
    </div>
  );
};

const dsCols = (f: number): Col[] => {
  const k = prog(f, B.toDataset, 50, EASE_IN_OUT);
  const avg = prog(f, B.featAvg, 36, EASE_IN_OUT);
  const days = prog(f, B.featDays, 36, EASE_IN_OUT);
  const tgt = prog(f, B.featTarget, 36, EASE_IN_OUT);
  return [
    { key: 'customer_id', w: mix(170, 122, k) },
    { key: 'city', w: mix(150, 104, k) },
    { key: 'order_count', w: mix(180, 132, k), align: 'right' },
    { key: 'total_spent', w: mix(180, 132, k), align: 'right' },
    { key: 'avg_order', w: mix(0, 118, avg), align: 'right', tint: avg > 0 ? brand.primary : undefined },
    {
      key: 'last',
      w: mix(220, 168, k),
      align: 'right',
      header: (
        <span style={{ position: 'relative', display: 'inline-block', width: '100%' }}>
          <span style={{ opacity: 1 - days }}>last_order</span>
          <span style={{ position: 'absolute', right: 0, top: 0, opacity: days, color: brand.primary }}>days_since_last</span>
        </span>
      ),
    },
    { key: 'returned_30d', w: mix(0, 150, tgt), align: 'right', tint: tgt > 0 ? brand.secondary : undefined },
  ];
};

const DatasetPanel: React.FC<{ f: number; rect: R; tableOpacity?: number; children?: React.ReactNode }> = ({ f, rect, tableOpacity = 1, children }) => {
  const k = prog(f, B.toDataset, 50, EASE_IN_OUT);
  const avg = prog(f, B.featAvg, 36, EASE_IN_OUT);
  const days = prog(f, B.featDays + 10, 26);
  const tgt = prog(f, B.featTarget, 36, EASE_IN_OUT);
  const flag = prog(f, B.nullFlag, 16);
  const fixed = prog(f, B.nullFix, 20);
  const rowLand = (r: number) => B.resultIn + 16 + r * B.resultRowStep;
  const isDataset = k > 0.5;

  const nullChip = (
    <div style={{ position: 'relative', opacity: flag, display: 'flex' }}>
      <Chip tone="amber" mono size={15} style={{ opacity: 1 - fixed }}>
        city: 54 NULL
      </Chip>
      <Chip tone="green" mono size={15} style={{ position: 'absolute', right: 0, opacity: fixed }}>
        NULL → 'Unknown'
      </Chip>
    </div>
  );

  return (
    <Panel
      {...rect}
      title={isDataset ? 'dataset' : 'result'}
      icon={isDataset ? 'dataset' : 'table'}
      meta={
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          {nullChip}
          <Meta>975 rows</Meta>
        </div>
      }
    >
      <div style={{ opacity: tableOpacity }}>
        <DataTable
          cols={dsCols(f)}
          rows={dsRows as Array<Array<string | number | null>>}
          rowH={mix(52, 50, k)}
          font={mix(22, 19, k)}
          headFont={mix(15, 14, k)}
          headH={40}
          colReveal={(c) => (c === 4 ? avg : c === 6 ? tgt : 1)}
          rowReveal={(r) => prog(f, rowLand(r), 20)}
          cell={(r, c) => {
            // NULL → Unknown on row 3 (customer 1003)
            if (c === 1 && dsRows[r][1] === null) {
              if (flag <= 0) return undefined;
              return {
                bg: fixed > 0.5 ? brand.tagGreen : brand.tagAmber,
                color: fixed > 0.5 ? '#15803D' : '#B45309',
                weight: 700,
                outline: `2px solid ${fixed > 0.5 ? 'rgba(22,163,74,0.5)' : 'rgba(217,119,6,0.55)'}`,
                content: fixed > 0.5 ? 'Unknown' : 'NULL',
              };
            }
            if (c === 5) {
              const dv = String(D[r].days_since_last);
              return {
                content: (
                  <span style={{ position: 'relative', display: 'inline-block', width: '100%' }}>
                    <span style={{ opacity: 1 - days }}>{dsRows[r][5]}</span>
                    <span style={{ position: 'absolute', right: 0, top: 0, opacity: days, color: brand.primary, fontWeight: 700 }}>{dv}</span>
                  </span>
                ),
              };
            }
            if (c === 4) return { color: brand.primary, weight: 700 };
            if (c === 6) return { color: brand.secondary, weight: 800, content: String(D[r].returned_30d) };
            if (c === 2 && k < 0.5) {
              const land = prog(f, rowLand(r), 14) - 0.7 * prog(f, rowLand(r) + 18, 30);
              if (land > 0.02) return { bg: `rgba(158,89,205,${0.2 * land})`, weight: 700 };
            }
            return undefined;
          }}
        />
        <div
          style={{
            direction: 'ltr',
            fontFamily: MONO,
            fontSize: 15,
            color: ui.textMuted,
            padding: '12px 22px',
            opacity: prog(f, rowLand(3) + 10, 20),
          }}
        >
          … 971 more rows
        </div>
      </div>
      {children}
    </Panel>
  );
};

/* ============================ P2 + P3 ================================= */
const DS_P2: R = { x: 20, y: 150, w: 960, h: 54 + 40 + 4 * 50 + 46 };
const DS_P3: R = { x: 20, y: 60, w: 960, h: 190 };
const CHART: R = { x: 20, y: 530, w: 470, h: 330 };
const FEAT: R = { x: 510, y: 530, w: 470, h: 330 };
const TRAIN: R = { x: 20, y: 280, w: 960, h: 300 };
const EVAL: R = { x: 20, y: 610, w: 470, h: 340 };
const COEF: R = { x: 510, y: 610, w: 470, h: 340 };

const DatasetAndModel: React.FC<{ f: number }> = ({ f }) => {
  if (f < B.toDataset) return null;
  const k = prog(f, B.toDataset, 50, EASE_IN_OUT);
  const toP3 = prog(f, B.splitBar, 44, EASE_IN_OUT);
  const rect = toP3 > 0 ? lerpRect(DS_P2, DS_P3, toP3) : lerpRect(RES_P1, DS_P2, k);
  const p4 = prog(f, B.toPipeline, 36, EASE_IN_OUT);
  const p2Panels = 1 - prog(f, B.p3, 30, EASE_IN_OUT);

  return (
    <div style={{ position: 'absolute', inset: 0, opacity: 1 - p4, scale: String(mix(1, 0.92, p4)) }}>
      <DatasetPanel f={f} rect={rect} tableOpacity={1 - prog(f, B.splitBar, 24)}>
        {toP3 > 0 && <SplitBar f={f} />}
      </DatasetPanel>

      {f >= B.chartIn && p2Panels > 0 && (
        <div style={{ position: 'absolute', inset: 0, opacity: p2Panels, translate: `0px ${(1 - p2Panels) * 30}px` }}>
          <RecencyChart f={f} />
          <FeaturePanel f={f} />
        </div>
      )}

      {f >= B.trainIn - 4 && <TrainingPanel f={f} />}
      {f >= B.evalIn - 4 && <EvalPanel f={f} />}
      {f >= B.coefIn - 4 && <CoefPanel f={f} />}
    </div>
  );
};

const SplitBar: React.FC<{ f: number }> = ({ f }) => {
  const t = prog(f, B.splitBar + 18, 40, EASE_SETTLE);
  const s = prog(f, B.splitBar + 40, 36, EASE_IN_OUT);
  const trainW = 852 * mix(1, 0.8, s);
  return (
    <div style={{ position: 'absolute', left: 40, top: 26, width: 880, direction: 'ltr', opacity: t }}>
      <div style={{ display: 'flex', gap: 12 * s, height: 56 }}>
        <div style={{ width: trainW, borderRadius: 12, background: brand.gradient, display: 'flex', alignItems: 'center', padding: '0 20px', boxSizing: 'border-box' }}>
          <span style={{ fontFamily: MONO, fontSize: 20, fontWeight: 800, color: '#fff', opacity: s }}>train · {M.trainRows}</span>
        </div>
        <div
          style={{
            width: 852 - trainW,
            borderRadius: 12,
            background: brand.tagPurple,
            border: `2px solid ${brand.secondary}`,
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: s,
            overflow: 'hidden',
          }}
        >
          <span style={{ fontFamily: MONO, fontSize: 20, fontWeight: 800, color: brand.primary, whiteSpace: 'nowrap' }}>test · {M.testRows}</span>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12, fontFamily: MONO, fontSize: 15, color: ui.textMuted, opacity: s }}>
        <span>80%</span>
        <span>features: order_count · total_spent · avg_order · days_since_last → returned_30d</span>
        <span>20%</span>
      </div>
    </div>
  );
};

const RecencyChart: React.FC<{ f: number }> = ({ f }) => {
  const inT = prog(f, B.chartIn, 36, EASE_SETTLE);
  const data = pipeline.recencyChart;
  const maxH = 170;
  return (
    <div style={{ opacity: inT, translate: `0px ${mix(30, 0, inT)}px` }}>
      <Panel {...CHART} title="returned_30d by recency" icon="chart" meta={<Meta>train</Meta>}>
        <div style={{ position: 'absolute', left: 34, right: 34, bottom: 52, height: maxH + 40, display: 'flex', alignItems: 'flex-end', gap: 26, direction: 'ltr' }}>
          {data.map((d, i) => {
            const g = prog(f, B.chartIn + 14 + i * 7, 40, EASE_SETTLE);
            return (
              <div key={d.bucket} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                <div style={{ fontFamily: MONO, fontSize: 18, fontWeight: 800, color: i === 0 ? brand.primary : brand.ink, opacity: g }}>{pct(d.returnRate * g, 0)}</div>
                <div
                  style={{
                    width: '100%',
                    height: d.returnRate * maxH * 1.3 * g,
                    borderRadius: '10px 10px 4px 4px',
                    background: i === 0 ? brand.gradient : `rgba(82,52,183,${0.28 - i * 0.05})`,
                  }}
                />
              </div>
            );
          })}
        </div>
        <div style={{ position: 'absolute', left: 34, right: 34, bottom: 18, display: 'flex', gap: 26, direction: 'ltr' }}>
          {data.map((d) => (
            <div key={d.bucket} style={{ flex: 1, textAlign: 'center', fontFamily: MONO, fontSize: 15, color: ui.textMuted }}>
              {d.bucket}
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
};

const FeaturePanel: React.FC<{ f: number }> = ({ f }) => {
  const inT = prog(f, B.featAvg - 14, 36, EASE_SETTLE);
  const items = [
    { at: B.featAvg, name: 'avg_order', expr: 'total_spent / order_count', color: brand.primary, kind: 'feature' },
    { at: B.featDays, name: 'days_since_last', expr: "'2026-10-01' − last_order", color: brand.primary, kind: 'feature' },
    { at: B.featTarget, name: 'returned_30d', expr: 'ordered again within 30 days', color: brand.secondary, kind: 'target' },
  ];
  return (
    <div style={{ opacity: inT, translate: `0px ${mix(30, 0, inT)}px` }}>
      <Panel {...FEAT} title="features" icon="spark">
        <div style={{ direction: 'ltr', padding: '14px 22px', fontFamily: MONO }}>
          {items.map((it) => {
            const t = prog(f, it.at, 30, EASE_SETTLE);
            return (
              <div key={it.name} style={{ height: 82, display: 'flex', flexDirection: 'column', justifyContent: 'center', borderBottom: `1px solid ${ui.line}`, opacity: t, translate: `${mix(-16, 0, t)}px 0px` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: 21, fontWeight: 800, color: it.color }}>{it.name}</span>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      letterSpacing: 1,
                      textTransform: 'uppercase',
                      color: it.kind === 'target' ? '#fff' : brand.primary,
                      background: it.kind === 'target' ? brand.secondary : brand.tagPurple,
                      padding: '3px 8px',
                      borderRadius: 6,
                    }}
                  >
                    {it.kind}
                  </span>
                </div>
                <div style={{ fontSize: 17, color: ui.textMuted, marginTop: 6 }}>= {it.expr}</div>
              </div>
            );
          })}
        </div>
      </Panel>
    </div>
  );
};

const TrainingPanel: React.FC<{ f: number }> = ({ f }) => {
  const inT = prog(f, B.trainIn - 4, 36, EASE_SETTLE);
  const draw = prog(f, B.trainIn + 18, B.trainDur, EASE_IN_OUT);
  const curve = M.lossCurve;
  const W = 760;
  const H = 170;
  const lo = 0.58;
  const hi = 0.7;
  const pts = curve.map((v, i) => [(i / (curve.length - 1)) * W, H - ((v - lo) / (hi - lo)) * H] as [number, number]);
  const n = Math.max(1, Math.floor(draw * (pts.length - 1)));
  const frac = draw * (pts.length - 1) - n + 1;
  const vis = pts.slice(0, n + 1);
  if (n < pts.length - 1 && frac < 1) {
    const a = pts[n];
    const b = pts[n + 1] ?? a;
    vis[vis.length - 1] = [mix(a[0], b[0], frac), mix(a[1], b[1], frac)];
  }
  const d = vis.map((p, i) => `${i ? 'L' : 'M'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const last = vis[vis.length - 1];
  const step = Math.round(draw * 400);
  const lossNow = curve[Math.min(curve.length - 1, Math.round(draw * (curve.length - 1)))];
  const done = prog(f, B.trainIn + 18 + B.trainDur, 16);
  return (
    <div style={{ opacity: inT, translate: `0px ${mix(30, 0, inT)}px` }}>
      <Panel
        {...TRAIN}
        title="model · training"
        icon="model"
        meta={
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <Chip tone="violet" mono size={15}>
              classification
            </Chip>
            <Chip tone="green" mono size={15} style={{ opacity: done }}>
              ✓ trained
            </Chip>
          </div>
        }
      >
        <div style={{ position: 'absolute', left: 40, top: 26, direction: 'ltr', fontFamily: MONO }}>
          <div style={{ fontSize: 15, color: ui.textMuted }}>log loss (train)</div>
          <div style={{ fontSize: 30, fontWeight: 800, color: brand.ink, marginTop: 4 }}>{lossNow.toFixed(3)}</div>
          <div style={{ fontSize: 15, color: ui.textMuted, marginTop: 14 }}>step</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: brand.primary, marginTop: 2 }}>{step}/400</div>
        </div>
        <svg style={{ position: 'absolute', left: 170, top: 30 }} width={W + 20} height={H + 20} viewBox={`-6 -6 ${W + 12} ${H + 12}`}>
          {[0, 0.5, 1].map((g) => (
            <line key={g} x1={0} x2={W} y1={H * g} y2={H * g} stroke={ui.line} strokeWidth={1.5} />
          ))}
          <path d={d} fill="none" stroke={brand.primary} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
          {draw > 0 && <circle cx={last[0]} cy={last[1]} r={7} fill="#fff" stroke={brand.secondary} strokeWidth={3.5} />}
        </svg>
      </Panel>
    </div>
  );
};

const EvalPanel: React.FC<{ f: number }> = ({ f }) => {
  const inT = prog(f, B.evalIn - 4, 36, EASE_SETTLE);
  const c = prog(f, B.evalIn + 10, 50, EASE_OUT);
  const acc = M.accuracy * c;
  const bar = (v: number, color: string, label: string, delay: number) => {
    const g = prog(f, B.evalIn + delay, 44, EASE_SETTLE);
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, height: 34 }}>
        <div style={{ width: 92, fontSize: 15, color: ui.textMuted }}>{label}</div>
        <div style={{ flex: 1, height: 14, borderRadius: 7, background: brand.soft, overflow: 'hidden' }}>
          <div style={{ width: `${v * 100 * g}%`, height: '100%', borderRadius: 7, background: color }} />
        </div>
        <div style={{ width: 66, textAlign: 'right', fontSize: 17, fontWeight: 800, color: brand.ink }}>{pct(v * g)}</div>
      </div>
    );
  };
  return (
    <div style={{ opacity: inT, translate: `0px ${mix(30, 0, inT)}px` }}>
      <Panel {...EVAL} title="evaluation" icon="chart" meta={<Meta>test · {M.testRows}</Meta>}>
        <div style={{ direction: 'ltr', fontFamily: MONO, padding: '20px 26px' }}>
          <div style={{ fontSize: 15, color: ui.textMuted }}>accuracy</div>
          <div style={{ fontSize: 64, fontWeight: 800, color: brand.primary, letterSpacing: -2, lineHeight: 1.05 }}>{pct(acc)}</div>
          <div style={{ marginTop: 14 }}>
            {bar(M.accuracy, brand.gradient, 'model', 14)}
            {bar(M.baselineAccuracy, '#C9C3DC', 'baseline', 22)}
          </div>
          <div style={{ marginTop: 10, fontSize: 15, color: ui.textMuted, opacity: prog(f, B.evalIn + 40, 24) }}>
            precision {pct(M.precision)} · recall {pct(M.recall)}
          </div>
        </div>
      </Panel>
    </div>
  );
};

const CoefPanel: React.FC<{ f: number }> = ({ f }) => {
  const inT = prog(f, B.coefIn - 4, 36, EASE_SETTLE);
  const entries = Object.entries(M.coefficients).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const maxAbs = 0.7;
  const half = 150;
  return (
    <div style={{ opacity: inT, translate: `0px ${mix(30, 0, inT)}px` }}>
      <Panel {...COEF} title="what drives it?" icon="spark" meta={<Meta>weights</Meta>}>
        <div style={{ direction: 'ltr', fontFamily: MONO, padding: '22px 22px 0' }}>
          {entries.map(([k, v], i) => {
            const g = prog(f, B.coefIn + 12 + i * 8, 40, EASE_SETTLE);
            const w = (Math.abs(v) / maxAbs) * half * g;
            const neg = v < 0;
            return (
              <div key={k} style={{ height: 58, display: 'flex', flexDirection: 'column', justifyContent: 'center', opacity: prog(f, B.coefIn + 8 + i * 8, 20) }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15 }}>
                  <span style={{ color: brand.ink, fontWeight: 700 }}>{k}</span>
                  <span style={{ color: neg ? '#B45309' : brand.primary, fontWeight: 800 }}>
                    {v > 0 ? '+' : '−'}
                    {Math.abs(v * g).toFixed(2)}
                  </span>
                </div>
                <div style={{ position: 'relative', height: 12, marginTop: 6 }}>
                  <div style={{ position: 'absolute', left: half + 64, top: -3, width: 2, height: 18, background: ui.lineStrong }} />
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      height: 12,
                      borderRadius: 6,
                      left: neg ? half + 64 - w : half + 65,
                      width: w,
                      background: neg ? brand.warning : brand.primary,
                      opacity: neg ? 0.75 : 1,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Panel>
    </div>
  );
};

/* ================================ P4 ================================== */
type NodeSpec = { key: string; rect: R; icon: 'table' | 'code' | 'dataset' | 'model'; en: string; ar: string; stat: string };
const NODES: NodeSpec[] = [
  { key: 'db', rect: { x: 530, y: 60, w: 430, h: 200 }, icon: 'table', en: 'Database', ar: 'قاعدة البيانات', stat: 'customers · orders · products' },
  { key: 'sql', rect: { x: 40, y: 60, w: 430, h: 200 }, icon: 'code', en: 'SQL Query', ar: 'ربط واستخراج', stat: 'JOIN · GROUP BY' },
  { key: 'ds', rect: { x: 40, y: 320, w: 430, h: 200 }, icon: 'dataset', en: 'Dataset', ar: 'تنظيف وخصائص', stat: '975 rows · 4 features' },
  { key: 'model', rect: { x: 530, y: 320, w: 430, h: 200 }, icon: 'model', en: 'Model', ar: 'تدريب وتقييم', stat: `accuracy ${pct(M.accuracy)} · test` },
];
const PRED: R = { x: 40, y: 580, w: 920, h: 360 };
const LINKS = [
  roundedPath([
    [530, 160],
    [470, 160],
  ]),
  roundedPath([
    [255, 260],
    [255, 320],
  ]),
  roundedPath([
    [470, 420],
    [530, 420],
  ]),
  roundedPath([
    [745, 520],
    [745, 580],
  ]),
];

const ProjectPipeline: React.FC<{ f: number }> = ({ f }) => {
  const nodeIn = (i: number) => prog(f, B.toPipeline + 14 + i * 9, 40, EASE_SETTLE);
  const linkT = (i: number) => prog(f, B.connectors + i * 22, 26, EASE_IN_OUT);
  // a single "data packet" walks the whole pipeline on «في مشروع واحد»
  const walk = (i: number) => interpolate(f, [B.connectors + 30 + i * 26, B.connectors + 52 + i * 26], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const active = (i: number) => {
    const a = prog(f, B.connectors + 30 + i * 26 - 6, 10);
    const b = prog(f, B.connectors + 30 + (i + 1) * 26 + 4, 20);
    return Math.max(0, a - b * 0.65);
  };
  const predT = prog(f, B.predIn - 10, 40, EASE_SETTLE);

  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      {NODES.map((n, i) => {
        const t = nodeIn(i);
        const act = active(i);
        return (
          <div key={n.key} style={{ opacity: t, translate: `0px ${mix(26, 0, t)}px` }}>
            <div
              style={{
                position: 'absolute',
                left: n.rect.x,
                top: n.rect.y,
                width: n.rect.w,
                height: n.rect.h,
                borderRadius: ui.radius,
                background: '#fff',
                boxShadow: `${ui.shadow}, 0 0 0 ${3 * act}px rgba(82,52,183,${0.55 * act})`,
                padding: '26px 28px',
                boxSizing: 'border-box',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontFamily: AR, fontSize: 30, fontWeight: 700, color: brand.ink, direction: 'rtl' }}>{n.ar}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, direction: 'ltr' }}>
                  <div style={{ width: 44, height: 44, borderRadius: 12, background: brand.tagPurple, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <PanelIcon kind={n.icon} color={brand.primary} size={26} />
                  </div>
                </div>
              </div>
              <div style={{ direction: 'ltr', fontFamily: MONO }}>
                <div style={{ fontSize: 24, fontWeight: 800, color: brand.primary }}>{n.en}</div>
                <div style={{ fontSize: 16, color: ui.textMuted, marginTop: 6 }}>{n.stat}</div>
              </div>
              <div style={{ position: 'absolute', top: 16, left: 18, fontFamily: MONO, fontSize: 14, fontWeight: 800, color: '#C2BCD6' }}>0{i + 1}</div>
            </div>
          </div>
        );
      })}

      {LINKS.map((l, i) => (
        <React.Fragment key={i}>
          <Connector d={l.d} length={l.length} progress={linkT(i)} width={4} />
          <Connector d={l.d} length={l.length} progress={1} width={0.01} dot={walk(i)} opacity={linkT(i)} />
        </React.Fragment>
      ))}

      {/* Prediction — the climax */}
      <div style={{ opacity: predT, translate: `0px ${mix(30, 0, predT)}px` }}>
        <PredictionCard f={f} />
      </div>
    </div>
  );
};

const PredictionCard: React.FC<{ f: number }> = ({ f }) => {
  const r = D[0]; // customer 1001 (in the held-out test split)
  const fill = prog(f, B.predIn + 16, 60, EASE_OUT);
  const glow = prog(f, B.predIn + 70, 30);
  const feats: Array<[string, string]> = [
    ['order_count', String(r.order_count)],
    ['total_spent', fmt(r.total_spent)],
    ['avg_order', fmt(r.avg_order)],
    ['days_since_last', String(r.days_since_last)],
  ];
  return (
    <div
      style={{
        position: 'absolute',
        left: PRED.x,
        top: PRED.y,
        width: PRED.w,
        height: PRED.h,
        borderRadius: ui.radius + 4,
        background: '#fff',
        boxShadow: `${ui.shadow}, 0 0 0 ${2 + 2 * glow}px rgba(82,52,183,${0.18 + 0.4 * glow})`,
        overflow: 'hidden',
      }}
    >
      <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(80% 90% at 100% 0%, rgba(158,89,205,0.10), transparent 60%)' }} />
      {/* header */}
      <div style={{ position: 'absolute', top: 26, left: 32, right: 32, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontFamily: AR, fontSize: 32, fontWeight: 800, color: brand.ink, direction: 'rtl' }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: brand.gradient, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <PanelIcon kind="spark" color="#fff" size={26} />
          </div>
          التوقّع
          <span style={{ fontFamily: MONO, fontSize: 20, color: brand.primary, fontWeight: 800 }}>Prediction</span>
        </div>
        <Chip tone="neutral" size={17}>
          نتيجة توضيحية
        </Chip>
      </div>
      {/* input row */}
      <div style={{ position: 'absolute', top: 100, left: 32, right: 32, direction: 'ltr', display: 'flex', gap: 10, fontFamily: MONO, alignItems: 'center' }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: brand.ink, padding: '10px 14px', borderRadius: 10, background: brand.soft }}>customer_id {r.customer_id}</div>
        {feats.map(([k, v], i) => (
          <div key={k} style={{ fontSize: 16, color: ui.textMuted, padding: '10px 12px', borderRadius: 10, border: `1px solid ${ui.line}`, opacity: prog(f, B.predIn + i * 5, 20), whiteSpace: 'nowrap' }}>
            {k} <b style={{ color: brand.ink }}>{v}</b>
          </div>
        ))}
      </div>
      {/* output */}
      <div style={{ position: 'absolute', top: 178, left: 32, right: 32 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', direction: 'rtl' }}>
          <div style={{ fontFamily: AR, fontSize: 30, fontWeight: 700, color: brand.ink }}>احتمال يطلب مرة ثانية خلال 30 يوم</div>
          <div style={{ fontFamily: MONO, fontSize: 76, fontWeight: 800, color: brand.primary, letterSpacing: -3, direction: 'ltr' }}>{Math.round(r.proba * 100 * fill)}%</div>
        </div>
        <div style={{ height: 22, borderRadius: 11, background: brand.soft, marginTop: 14, overflow: 'hidden', direction: 'ltr' }}>
          <div style={{ width: `${r.proba * 100 * fill}%`, height: '100%', borderRadius: 11, background: brand.gradient }} />
        </div>
      </div>
    </div>
  );
};
