import type { Look } from './theme.ts';

/** A closed curve around (12, 12): n petals, a how deep they go, r how far out. */
function petals(n: number, a: number, r: number): string {
  let o = '';
  for (let i = 0; i < 72; i++) {
    const t = (i * Math.PI) / 36 - Math.PI / 2;
    const q = r * (1 - a + a * Math.cos(n * (t + Math.PI / 2)));
    o += `${i ? 'L' : 'M'}${(12 + q * Math.cos(t)).toFixed(1)} ${(12 + q * Math.sin(t)).toFixed(1)}`;
  }
  return o + 'Z';
}

const n1 = (x: number) => +x.toFixed(1);
const circle = (x: number, y: number, r: number) => `M${n1(x - r)} ${n1(y)}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z`;
const square = (s: number) => `M${12 - s / 2} ${12 - s / 2}h${s}v${s}h${-s}Z`;
/** A drop of water, s from its middle to its round end. */
const drop = (x: number, y: number, s: number) =>
  `M${n1(x)} ${n1(y - 1.25 * s)}C${n1(x + 0.3 * s)} ${n1(y - 0.65 * s)} ${n1(x + 0.8 * s)} ${n1(y - 0.2 * s)} ${n1(x + 0.8 * s)} ${n1(y + 0.25 * s)}A${n1(0.8 * s)} ${n1(0.8 * s)} 0 1 1 ${n1(x - 0.8 * s)} ${n1(y + 0.25 * s)}C${n1(x - 0.8 * s)} ${n1(y - 0.2 * s)} ${n1(x - 0.3 * s)} ${n1(y - 0.65 * s)} ${n1(x)} ${n1(y - 1.25 * s)}Z`;
/** A pointed leaf from (x, y), leaning by `turn` degrees. */
function leaf(x: number, y: number, turn: number, long: number, wide: number): string {
  const t = (turn * Math.PI) / 180, at = (across: number, up: number) => `${n1(x + across * Math.cos(t) + up * Math.sin(t))} ${n1(y + across * Math.sin(t) - up * Math.cos(t))}`;
  return `M${at(0, 0)}C${at(wide, long * 0.3)} ${at(wide * 0.8, long * 0.62)} ${at(0, long)}C${at(-wide * 0.8, long * 0.62)} ${at(-wide, long * 0.3)} ${at(0, 0)}Z`;
}
/** Round petals around the middle, with a dot left open when `eye` is given. */
const blossom = (n: number, out: number, r: number, eye = 0) =>
  Array.from({ length: n }, (_, i) => { const t = (2 * Math.PI * i) / n - Math.PI / 2; return circle(12 + out * Math.cos(t), 12 + out * Math.sin(t), r); }).join('') + (eye ? '' : circle(12, 12, out * 0.62));
/** Wedges of a cut fruit, from angle `from` over `all` degrees. */
function slice(n: number, r: number, from: number, all: number, gap: number, down = 0): string {
  let o = '';
  for (let i = 0; i < n; i++) {
    const a = ((from + (all * i) / n) * Math.PI) / 180, b = ((from + (all * (i + 1)) / n) * Math.PI) / 180, m = (a + b) / 2, x = 12 + gap * Math.cos(m), y = 12 + down + gap * Math.sin(m), s = r - gap;
    o += `M${n1(x)} ${n1(y)}L${n1(x + s * Math.cos(a))} ${n1(y + s * Math.sin(a))}A${n1(s)} ${n1(s)} 0 0 1 ${n1(x + s * Math.cos(b))} ${n1(y + s * Math.sin(b))}Z`;
  }
  return o;
}

/** Five marks for each look: nothing spent, then more and more. */
export const MARKS: Record<Look, string[]> = {
  kiri: [petals(1, 0, 8), petals(1, 0, 3), petals(1, 0, 6.5), petals(4, 0.17, 10.5), petals(8, 0.075, 12)],
  ai: [drop(12, 12.6, 7.4), drop(12, 12.4, 3.6), drop(12, 13, 8), drop(6.8, 13, 6.4) + drop(17.2, 13, 6.4), drop(12, 6.4, 5.8) + drop(5.6, 17.4, 5.8) + drop(18.4, 17.4, 5.8)],
  take: [leaf(12, 21, 0, 18, 7), leaf(12, 16.5, 0, 9, 3.4), leaf(12, 21.5, 0, 19, 7.4), leaf(12, 21.5, -27, 20, 6.4) + leaf(12, 21.5, 27, 20, 6.4), leaf(12, 22.5, 0, 22.5, 6) + leaf(12, 22.5, -48, 18, 5.4) + leaf(12, 22.5, 48, 18, 5.4)],
  ume: [circle(12, 12, 8), circle(12, 12, 3), blossom(3, 4.4, 3.8), blossom(5, 6, 4), blossom(5, 7.6, 4.5, 1) + circle(12, 12, 2.4)],
  katsuji: [square(15), square(5), square(11), square(17), square(24)],
  lemon: [circle(12, 12, 8), circle(12, 12, 3), slice(3, 10.5, 180, 180, 1.4, 5), slice(6, 10.5, -90, 360, 1.3), slice(8, 12.6, -90, 360, 1.5)],
};

/** Where one mark ends and the next begins, from what a day may take on average. */
export function steps(perDay: number): [number, number, number] {
  if (perDay <= 0) return [400, 800, 1400];
  const round = (x: number) => Math.max(50, x < 1000 ? Math.round(x / 50) * 50 : Math.round(x / 100) * 100);
  const a = round(perDay * 0.45), b = Math.max(a + 50, round(perDay * 0.9)), c = Math.max(b + 50, round(perDay * 1.5));
  return [a, b, c];
}

export const markOf = (spent: number, s: [number, number, number]): number =>
  spent <= 0 ? 0 : spent < s[0] ? 1 : spent < s[1] ? 2 : spent < s[2] ? 3 : 4;
