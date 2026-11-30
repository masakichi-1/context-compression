/**
 * A trophy cup in SVG: gold for a GI, silver for a GII, bronze for a GIII, and a dim outline for one not yet won.
 * The race name goes on its plate.
 */
export type TrophyKind = 'g1' | 'g2' | 'g3' | 'empty';

const FILL: Record<TrophyKind, { a: string; b: string; c: string }> = {
  g1: { a: '#f4dc8e', b: '#d1a53a', c: '#8a6a1c' },
  g2: { a: '#eef1f4', b: '#b8c0c8', c: '#6f7882' },
  g3: { a: '#e6b48a', b: '#bb7f4a', c: '#764a28' },
  empty: { a: 'none', b: 'none', c: 'none' },
};

export function Trophy({ kind, size = 72, shine = false }: { kind: TrophyKind; size?: number; shine?: boolean }) {
  const f = FILL[kind];
  const id = `tr-${kind}`;
  const empty = kind === 'empty';
  const stroke = empty ? 'rgba(255,255,255,0.22)' : f.c;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" style={shine ? { animation: 'trShine 1.6s ease-out 1' } : undefined}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={f.a} />
          <stop offset="0.55" stopColor={f.b} />
          <stop offset="1" stopColor={f.c} />
        </linearGradient>
      </defs>
      <g fill={empty ? 'none' : `url(#${id})`} stroke={stroke} strokeWidth="1.6" strokeLinejoin="round" strokeDasharray={empty ? '3 3' : undefined}>
        <path d="M18 8h28v14c0 9-6 15-14 15s-14-6-14-15z" />
        <path d="M18 12H9c0 8 3 13 10 14M46 12h9c0 8-3 13-10 14" fill="none" />
        <path d="M29 37h6v8h-6z" />
        <path d="M22 45h20l2 6H20z" />
        <rect x="17" y="51" width="30" height="5" rx="1.5" />
      </g>
      {!empty && <path d="M24 12c0 7 3 12 7 14" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="2" strokeLinecap="round" />}
    </svg>
  );
}
