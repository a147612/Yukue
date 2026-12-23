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

/** Ring, dot, circle, clover, flower: nothing spent, then more and more. */
export const MARKS = [petals(1, 0, 8), petals(1, 0, 3), petals(1, 0, 6.5), petals(4, 0.17, 10.5), petals(8, 0.075, 12)];

/** Where one mark ends and the next begins, from what a day may take on average. */
export function steps(perDay: number): [number, number, number] {
  if (perDay <= 0) return [400, 800, 1400];
  const round = (x: number) => Math.max(50, x < 1000 ? Math.round(x / 50) * 50 : Math.round(x / 100) * 100);
  const a = round(perDay * 0.45), b = Math.max(a + 50, round(perDay * 0.9)), c = Math.max(b + 50, round(perDay * 1.5));
  return [a, b, c];
}

export const markOf = (spent: number, s: [number, number, number]): number =>
  spent <= 0 ? 0 : spent < s[0] ? 1 : spent < s[1] ? 2 : spent < s[2] ? 3 : 4;
