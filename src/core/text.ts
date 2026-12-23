/** Full-width letters, spaces and case do not matter when looking for a name. */
export const fold = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
