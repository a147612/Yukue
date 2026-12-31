/** Marks nobody sees that a message may put around a name: which way it is read, or a space of no width. */
const UNSEEN = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
export const seenOnly = (s: string): string => s.replace(UNSEEN, '');

const known = new Map<string, string>();
/** Full-width letters, spaces and case do not matter when looking for a name. */
export function fold(s: string): string {
  let f = known.get(s);
  if (f === undefined) known.set(s, f = seenOnly(s).normalize('NFKC').toLowerCase().replace(/\s+/g, ''));
  return f;
}
