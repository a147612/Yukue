const known = new Map<string, string>();
/** Full-width letters, spaces and case do not matter when looking for a name. */
export function fold(s: string): string {
  let f = known.get(s);
  if (f === undefined) known.set(s, f = s.normalize('NFKC').toLowerCase().replace(/\s+/g, ''));
  return f;
}
