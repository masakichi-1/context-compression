import { useState, type ReactElement } from 'react';
import { BODY_PATTERNS, CAP_PATTERNS, PATTERN_LABEL, SILK_COLORS, SLEEVE_PATTERNS, type JockeySilks } from '../../jockey/Silks';
import css from '../screens.module.css';

const COLOR_LABEL: Record<string, string> = {
  '#c8102e': '赤',
  '#003da5': '青',
  '#ffd100': '黄',
  '#00843d': '緑',
  '#5f259f': '紫',
  '#ff6a13': '橙',
  '#ffffff': '白',
  '#111111': '黒',
  '#e31c79': '桃',
  '#00a3e0': '水色',
  '#8a1538': 'えんじ',
  '#7c878e': '灰',
  '#f2a900': '山吹',
  '#006a4e': '深緑',
};

/** Flat 2D preview of the silks (same patterns as the 3D shader, approximated). */
export function SilksPreview({ s, size = 120 }: { s: JockeySilks; size?: number }) {
  const body = patternFill('b', s.bodyPattern, s.body, s.bodyPatternColor);
  const sleeve = patternFill('s', s.sleevePattern, s.sleeves, s.sleevePatternColor);
  const cap = patternFill('c', s.capPattern, s.cap, s.capPatternColor);
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="勝負服のプレビュー" data-testid="silks-preview">
      <defs>
        {body.def}
        {sleeve.def}
        {cap.def}
      </defs>
      <path d="M38 6 Q50 -2 62 6 L62 14 L38 14 Z" fill={cap.fill} stroke="#333" strokeWidth="0.8" />
      <circle cx="50" cy="1.8" r="1.8" fill={s.capPatternColor} />
      <path d="M30 26 L12 58 L22 63 L36 40 Z" fill={sleeve.fill} stroke="#333" strokeWidth="0.8" />
      <path d="M70 26 L88 58 L78 63 L64 40 Z" fill={sleeve.fill} stroke="#333" strokeWidth="0.8" />
      <path d="M36 20 Q50 26 64 20 L70 26 L66 92 L34 92 L30 26 Z" fill={body.fill} stroke="#333" strokeWidth="0.8" />
    </svg>
  );
}

function patternFill(id: string, pattern: string, base: string, ink: string): { fill: string; def: ReactElement | null } {
  const pid = `silk-${id}-${pattern}-${base.slice(1)}-${ink.slice(1)}`;
  const tile = (w: number, h: number, children: ReactElement, extra: Record<string, string> = {}) => (
    <pattern id={pid} width={w} height={h} patternUnits="userSpaceOnUse" {...extra}>
      <rect width={w} height={h} fill={base} />
      {children}
    </pattern>
  );
  let def: ReactElement | null = null;
  switch (pattern) {
    case 'hoops':
      def = tile(10, 10, <rect y="5" width="10" height="5" fill={ink} />);
      break;
    case 'stripes':
      def = tile(8, 10, <rect x="4" width="4" height="10" fill={ink} />);
      break;
    case 'armlets':
      def = tile(100, 100, <><rect y="44" width="100" height="5" fill={ink} /><rect y="52" width="100" height="5" fill={ink} /></>);
      break;
    case 'spots':
      def = tile(10, 10, <circle cx="5" cy="5" r="2.4" fill={ink} />);
      break;
    case 'diamonds':
      def = tile(12, 12, <path d="M6 1 L11 6 L6 11 L1 6 Z" fill={ink} />);
      break;
    case 'chevrons':
      def = tile(12, 10, <path d="M0 2 L6 7 L12 2 L12 5 L6 10 L0 5 Z" fill={ink} />);
      break;
    case 'quartered':
      def = tile(100, 100, <><rect x="50" width="50" height="50" fill={ink} /><rect y="50" width="50" height="50" fill={ink} /></>);
      break;
    case 'hoop':
      def = tile(100, 100, <rect y="48" width="100" height="12" fill={ink} />);
      break;
    case 'sash':
      def = tile(100, 100, <path d="M60 18 L72 26 L40 92 L28 86 Z" fill={ink} />);
      break;
    case 'cross':
      def = tile(100, 100, <><path d="M60 18 L72 26 L40 92 L28 86 Z" fill={ink} /><path d="M40 18 L28 26 L60 92 L72 86 Z" fill={ink} /></>);
      break;
    case 'braces':
      def = tile(100, 100, <><rect x="38" width="6" height="100" fill={ink} /><rect x="56" width="6" height="100" fill={ink} /></>);
      break;
    default:
      return { fill: base, def: null };
  }
  return { fill: `url(#${pid})`, def };
}

/** Editor for the player's 勝負服 (body, sleeves, cap: colour, pattern, pattern colour). */
export function SilksEditor({ initial, onSave, onCancel, busy }: { initial: JockeySilks; onSave: (s: JockeySilks) => void; onCancel: () => void; busy: boolean }) {
  const [s, setS] = useState<JockeySilks>(initial);
  const color = (key: keyof JockeySilks, label: string) => (
    <label className={css.field}>
      {label}
      <select value={s[key]} onChange={(e) => setS({ ...s, [key]: e.target.value })} data-testid={`silks-${key}`}>
        {SILK_COLORS.map((c) => (
          <option key={c} value={c}>{COLOR_LABEL[c] ?? c}</option>
        ))}
      </select>
    </label>
  );
  const pattern = (key: 'bodyPattern' | 'sleevePattern' | 'capPattern', label: string, list: readonly string[]) => (
    <label className={css.field}>
      {label}
      <select value={s[key]} onChange={(e) => setS({ ...s, [key]: e.target.value } as JockeySilks)} data-testid={`silks-${key}`}>
        {list.map((p) => (
          <option key={p} value={p}>{PATTERN_LABEL[p as keyof typeof PATTERN_LABEL]}</option>
        ))}
      </select>
    </label>
  );
  return (
    <div className={css.row} style={{ alignItems: 'flex-start', gap: 16 }} data-testid="silks-editor">
      <SilksPreview s={s} />
      <div style={{ display: 'grid', gap: 6, gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', flex: 1 }}>
        {color('body', '胴の色')}
        {pattern('bodyPattern', '胴の柄', BODY_PATTERNS)}
        {color('bodyPatternColor', '胴の柄の色')}
        {color('sleeves', '袖の色')}
        {pattern('sleevePattern', '袖の柄', SLEEVE_PATTERNS)}
        {color('sleevePatternColor', '袖の柄の色')}
        {color('cap', '帽子の色')}
        {pattern('capPattern', '帽子の柄', CAP_PATTERNS)}
        {color('capPatternColor', '帽子の柄の色')}
        <div className={css.row} style={{ gridColumn: '1 / -1' }}>
          <button className={css.primary} disabled={busy} onClick={() => onSave(s)} data-testid="silks-save">保存</button>
          <button className={css.secondary} disabled={busy} onClick={onCancel}>閉じる</button>
        </div>
      </div>
    </div>
  );
}
