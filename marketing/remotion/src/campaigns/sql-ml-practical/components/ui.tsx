import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { brand } from '../config/campaign';
import { AR, MONO } from '../../../shared/brand/fonts';
import { Rect } from '../../../shared/motion/layout';

/* ------------------------------------------------------------------ */
/* Design tokens for the campaign UI system (derived from ETRA tokens) */
/* ------------------------------------------------------------------ */
export const ui = {
  line: '#ECE8F5',
  lineStrong: '#DCD5EE',
  headerBg: '#FBFAFE',
  rowAlt: '#FCFBFF',
  textMuted: '#7A7590',
  shadow: '0 34px 70px -28px rgba(82,52,183,0.30), 0 10px 24px -12px rgba(23,20,31,0.10), 0 0 0 1px rgba(82,52,183,0.06)',
  shadowSoft: '0 18px 40px -22px rgba(82,52,183,0.28), 0 0 0 1px rgba(82,52,183,0.05)',
  radius: 22,
  syntax: {
    keyword: brand.primary,
    func: brand.secondary,
    literal: brand.warning,
    ident: brand.ink,
    alias: '#8A84A3',
    punct: '#9A95AE',
  },
};

/* ------------------------------------------------------------------ */
/* Backdrop: calm light surface + precision dot grid with slow parallax */
/* ------------------------------------------------------------------ */
export const Backdrop: React.FC<{ tint?: number }> = ({ tint = 1 }) => {
  const frame = useCurrentFrame();
  const drift = frame * 0.06;
  return (
    <AbsoluteFill style={{ background: brand.surface }}>
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(circle at 1px 1px, rgba(82,52,183,${0.13 * tint}) 1.2px, transparent 1.6px)`,
          backgroundSize: '36px 36px',
          backgroundPosition: `${-drift}px ${-drift * 0.5}px`,
          maskImage: 'radial-gradient(ellipse 85% 75% at 50% 45%, #000 30%, transparent 100%)',
        }}
      />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(60% 45% at 85% 8%, rgba(158,89,205,0.10), transparent 70%), radial-gradient(55% 40% at 10% 95%, rgba(82,52,183,0.08), transparent 70%)',
        }}
      />
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------ */
/* Stage: a 1000×1000 design space scaled into a region, with camera    */
/* ------------------------------------------------------------------ */
export const Stage: React.FC<{
  rect: Rect;
  camera?: { scale?: number; x?: number; y?: number };
  children: React.ReactNode;
  style?: React.CSSProperties;
  /** clip zoomed content to the stage (+ a small margin for panel shadows) */
  clip?: number;
}> = ({ rect, camera, children, style, clip }) => {
  const s = rect.w / 1000;
  const c = { scale: 1, x: 0, y: 0, ...camera };
  return (
    <div style={{ position: 'absolute', left: rect.x, top: rect.y, width: rect.w, height: rect.h, ...style }}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: 1000,
          height: 1000,
          transformOrigin: '0 0',
          transform: `scale(${s})`,
          clipPath: clip !== undefined ? `inset(${-clip}px)` : undefined,
          // soft edges so the camera never produces a hard cut line
          maskImage:
            clip !== undefined
              ? `linear-gradient(to bottom, transparent ${-clip}px, #000 ${clip}px, #000 calc(100% - ${clip}px), transparent calc(100% + ${clip}px))`
              : undefined,
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transformOrigin: '500px 500px',
            transform: `translate(${c.x}px, ${c.y}px) scale(${c.scale})`,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Panel: product-window card used by every workspace surface          */
/* ------------------------------------------------------------------ */
export const Panel: React.FC<{
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  meta?: React.ReactNode;
  icon?: 'table' | 'code' | 'dataset' | 'model' | 'chart' | 'spark';
  accent?: string;
  style?: React.CSSProperties;
  bodyStyle?: React.CSSProperties;
  headerH?: number;
  children?: React.ReactNode;
}> = ({ x, y, w, h, title, meta, icon = 'table', accent = brand.primary, style, bodyStyle, headerH = 54, children }) => (
  <div
    style={{
      position: 'absolute',
      left: x,
      top: y,
      width: w,
      height: h,
      background: brand.paper,
      borderRadius: ui.radius,
      boxShadow: ui.shadow,
      overflow: 'hidden',
      ...style,
    }}
  >
    <div
      style={{
        height: headerH,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '0 18px',
        borderBottom: `1px solid ${ui.line}`,
        background: ui.headerBg,
        direction: 'ltr',
      }}
    >
      <PanelIcon kind={icon} color={accent} />
      <div style={{ fontFamily: MONO, fontSize: 19, fontWeight: 700, color: brand.ink, letterSpacing: -0.2, whiteSpace: 'nowrap' }}>
        {title}
      </div>
      <div style={{ flex: 1 }} />
      {meta}
    </div>
    <div style={{ position: 'relative', height: h - headerH, ...bodyStyle }}>{children}</div>
  </div>
);

export const PanelIcon: React.FC<{ kind: string; color: string; size?: number }> = ({ kind, color, size = 22 }) => {
  const p = { fill: 'none', stroke: color, strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      {kind === 'table' && (
        <>
          <rect x="3" y="4" width="18" height="16" rx="3" {...p} />
          <path d="M3 9.5h18M9 9.5V20" {...p} />
        </>
      )}
      {kind === 'code' && <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14" {...p} />}
      {kind === 'dataset' && (
        <>
          <ellipse cx="12" cy="6" rx="8" ry="3" {...p} />
          <path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" {...p} />
        </>
      )}
      {kind === 'model' && (
        <>
          <circle cx="6" cy="12" r="2.4" {...p} />
          <circle cx="18" cy="6" r="2.4" {...p} />
          <circle cx="18" cy="18" r="2.4" {...p} />
          <path d="M8.2 11l7.6-4M8.2 13l7.6 4" {...p} />
        </>
      )}
      {kind === 'chart' && <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" {...p} />}
      {kind === 'spark' && <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6" {...p} />}
    </svg>
  );
};

/* ------------------------------------------------------------------ */
/* Chip / Pill                                                          */
/* ------------------------------------------------------------------ */
export const Chip: React.FC<{
  children: React.ReactNode;
  tone?: 'violet' | 'green' | 'amber' | 'neutral' | 'solid';
  mono?: boolean;
  size?: number;
  style?: React.CSSProperties;
  dir?: 'rtl' | 'ltr';
}> = ({ children, tone = 'violet', mono = false, size = 16, style, dir }) => {
  const tones = {
    violet: { bg: brand.tagPurple, fg: brand.primary },
    green: { bg: brand.tagGreen, fg: '#15803D' },
    amber: { bg: brand.tagAmber, fg: '#B45309' },
    neutral: { bg: '#F3F1F8', fg: '#5B5670' },
    solid: { bg: brand.primary, fg: '#fff' },
  }[tone];
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        padding: `${size * 0.36}px ${size * 0.8}px`,
        borderRadius: 999,
        background: tones.bg,
        color: tones.fg,
        fontFamily: mono ? MONO : AR,
        fontSize: size,
        fontWeight: mono ? 700 : 700,
        whiteSpace: 'nowrap',
        lineHeight: 1.1,
        direction: dir,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* DataTable: precise, data-driven table (LTR, SQL identifiers)         */
/* ------------------------------------------------------------------ */
export type Col = { key: string; w: number; align?: 'left' | 'right'; header?: React.ReactNode; tint?: string };
export type CellState = { bg?: string; color?: string; outline?: string; content?: React.ReactNode; weight?: number; opacity?: number };

export const DataTable: React.FC<{
  cols: Col[];
  rows: Array<Array<string | number | null>>;
  rowH?: number;
  font?: number;
  headFont?: number;
  /** per-row visibility 0..1 */
  rowReveal?: (r: number) => number;
  /** per-column width factor 0..1 (layout morph) */
  colReveal?: (c: number) => number;
  cell?: (r: number, c: number) => CellState | undefined;
  rowStyle?: (r: number) => React.CSSProperties | undefined;
  headH?: number;
}> = ({ cols, rows, rowH = 40, font = 18, headFont = 14, rowReveal, colReveal, cell, rowStyle, headH = 38 }) => {
  const widths = cols.map((c, i) => c.w * (colReveal ? colReveal(i) : 1));
  return (
    <div style={{ direction: 'ltr', padding: '0 14px', fontFamily: MONO }}>
      <div style={{ display: 'flex', height: headH, alignItems: 'center', borderBottom: `1px solid ${ui.line}` }}>
        {cols.map((c, i) => (
          <div
            key={c.key}
            style={{
              width: widths[i],
              overflow: 'hidden',
              whiteSpace: 'nowrap',
              fontSize: headFont,
              fontWeight: 700,
              color: c.tint ?? ui.textMuted,
              textAlign: c.align ?? 'left',
              padding: '0 8px',
              boxSizing: 'border-box',
              letterSpacing: 0.2,
              opacity: colReveal ? colReveal(i) : 1,
            }}
          >
            {c.header ?? c.key}
          </div>
        ))}
      </div>
      {rows.map((row, r) => {
        const rv = rowReveal ? rowReveal(r) : 1;
        return (
          <div
            key={r}
            style={{
              display: 'flex',
              height: rowH,
              alignItems: 'center',
              borderBottom: `1px solid ${ui.line}`,
              opacity: rv,
              translate: `0px ${(1 - rv) * 10}px`,
              ...rowStyle?.(r),
            }}
          >
            {row.map((v, c) => {
              const st = cell?.(r, c);
              const isNull = v === null;
              return (
                <div
                  key={c}
                  style={{
                    width: widths[c],
                    overflow: 'hidden',
                    whiteSpace: 'nowrap',
                    fontSize: font,
                    fontWeight: st?.weight ?? 500,
                    color: st?.color ?? (isNull ? '#B45309' : brand.ink),
                    textAlign: cols[c].align ?? 'left',
                    padding: '0 8px',
                    boxSizing: 'border-box',
                    height: rowH - 8,
                    lineHeight: `${rowH - 8}px`,
                    borderRadius: 8,
                    background: st?.bg ?? (cols[c].tint ? 'rgba(158,89,205,0.07)' : undefined),
                    outline: st?.outline,
                    outlineOffset: -2,
                    opacity: (colReveal ? colReveal(c) : 1) * (st?.opacity ?? 1),
                  }}
                >
                  {st?.content ?? (isNull ? 'NULL' : String(v))}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};

/** x-center (inside a panel) of column `i` for a DataTable (padding 14). */
export const colCenter = (cols: Col[], i: number): number =>
  14 + cols.slice(0, i).reduce((a, c) => a + c.w, 0) + cols[i].w / 2;

/* ------------------------------------------------------------------ */
/* SQL syntax highlighting (tiny tokenizer, deterministic)              */
/* ------------------------------------------------------------------ */
const KEYWORDS = new Set(['SELECT', 'FROM', 'JOIN', 'ON', 'WHERE', 'GROUP', 'BY', 'AS']);
const FUNCS = new Set(['COUNT', 'SUM', 'MAX']);

export const highlightSQL = (line: string): React.ReactNode[] => {
  const parts = line.match(/('[^']*'?)|([A-Za-z_][A-Za-z_0-9]*)|(\s+)|([^\sA-Za-z_']+)/g) ?? [];
  let prevAs = false;
  return parts.map((tok, i) => {
    let color: string = ui.syntax.ident;
    let weight = 500;
    if (tok.startsWith("'")) color = ui.syntax.literal;
    else if (KEYWORDS.has(tok)) {
      color = ui.syntax.keyword;
      weight = 800;
    } else if (FUNCS.has(tok)) {
      color = ui.syntax.func;
      weight = 700;
    } else if (/^[^\sA-Za-z_]+$/.test(tok)) color = ui.syntax.punct;
    else if (prevAs) color = brand.primary;
    if (tok.trim()) prevAs = tok === 'AS';
    return (
      <span key={i} style={{ color, fontWeight: weight }}>
        {tok}
      </span>
    );
  });
};

/* ------------------------------------------------------------------ */
/* Connector: SVG path that draws itself, with an optional travelling dot */
/* ------------------------------------------------------------------ */
export const Connector: React.FC<{
  d: string;
  length: number;
  progress: number;
  color?: string;
  width?: number;
  dot?: number; // 0..1 position of travelling dot, or undefined
  dashed?: boolean;
  opacity?: number;
}> = ({ d, length, progress, color = brand.primary, width = 2.5, dot, dashed, opacity = 1 }) => (
  <svg style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', opacity }} width={1000} height={1000}>
    <path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={dashed ? '2 9' : `${length} ${length}`}
      strokeDashoffset={dashed ? 0 : length * (1 - progress)}
      style={dashed ? { clipPath: `inset(0 ${(1 - progress) * 100}% 0 0)` } : undefined}
    />
    {dot !== undefined && dot > 0 && dot < 1 && (
      <circle r={6} fill={brand.secondary} style={{ offsetPath: `path('${d}')`, offsetDistance: `${dot * 100}%` } as React.CSSProperties} />
    )}
  </svg>
);

/** Orthogonal rounded path helper: points → "M ... " with rounded corners of radius r. */
export const roundedPath = (pts: Array<[number, number]>, r = 16): { d: string; length: number } => {
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  let length = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    length += Math.hypot(x1 - x0, y1 - y0);
    if (i < pts.length - 1) {
      const [x2, y2] = pts[i + 1];
      const l1 = Math.hypot(x1 - x0, y1 - y0);
      const l2 = Math.hypot(x2 - x1, y2 - y1);
      const rr = Math.min(r, l1 / 2, l2 / 2);
      const ax = x1 - ((x1 - x0) / l1) * rr;
      const ay = y1 - ((y1 - y0) / l1) * rr;
      const bx = x1 + ((x2 - x1) / l2) * rr;
      const by = y1 + ((y2 - y1) / l2) * rr;
      d += ` L ${ax} ${ay} Q ${x1} ${y1} ${bx} ${by}`;
    } else d += ` L ${x1} ${y1}`;
  }
  return { d, length };
};

/* ------------------------------------------------------------------ */
/* Arabic text helpers                                                   */
/* ------------------------------------------------------------------ */
export const Ar: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div style={{ fontFamily: AR, direction: 'rtl', textAlign: 'right', color: brand.ink, ...style }}>{children}</div>
);

/** Inline Latin / code inside Arabic text, isolated for correct bidi. */
export const Ltr: React.FC<{ children: React.ReactNode; mono?: boolean; style?: React.CSSProperties }> = ({ children, mono, style }) => (
  <bdi dir="ltr" style={{ fontFamily: mono ? MONO : undefined, unicodeBidi: 'isolate', ...style }}>
    {children}
  </bdi>
);

/** Arabic text that may contain Latin words (SQL, JOIN, Dataset): each Latin run is bidi-isolated. */
export const Mixed: React.FC<{ text: string; latinStyle?: React.CSSProperties }> = ({ text, latinStyle }) => {
  const parts = text.split(/([A-Za-z][A-Za-z0-9 •.]*[A-Za-z0-9])/g).filter(Boolean);
  return (
    <>
      {parts.map((p, i) =>
        /^[A-Za-z]/.test(p) ? (
          <Ltr key={i} style={latinStyle}>
            {p}
          </Ltr>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        ),
      )}
    </>
  );
};
