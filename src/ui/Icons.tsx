import type { Category } from '../core/types.ts';
import { CATEGORY_PATHS, UI_PATHS } from './iconPaths.ts';

const frame = (size: number, width: number) => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: width,
  strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, className: 'icon',
}) as const;

export function Icon({ name, size = 22, width = 1.4 }: { name: keyof typeof UI_PATHS; size?: number; width?: number }) {
  return <svg {...frame(size, width)}><path d={UI_PATHS[name]} /></svg>;
}

/** Drawn once, for a tap that said yes. */
export const Tick = ({ size = 20, width = 2.2 }) => <svg {...frame(size, width)}><path className="tick" d={UI_PATHS.check} /></svg>;

/** The colour of a category: that of its big one, or of the one its icon was borrowed from. */
export function hue(cat?: Pick<Category, 'id' | 'parentId' | 'icon'>): string {
  const from = cat?.parentId ?? cat?.icon ?? cat?.id ?? 'other';
  return `var(--c-${from.split('/')[0]}, var(--c-other))`;
}

/** A category's own icon, or that of the big one it belongs to. */
export function CategoryIcon({ cat, size = 22, width = 1.4 }: { cat?: Pick<Category, 'id' | 'parentId' | 'icon'>; size?: number; width?: number }) {
  const paths = CATEGORY_PATHS[cat?.icon ?? ''] ?? CATEGORY_PATHS[cat?.id ?? ''] ?? CATEGORY_PATHS[cat?.parentId ?? ''] ?? CATEGORY_PATHS.other;
  return <svg {...frame(size, width)}>{paths.map((d) => <path key={d} d={d} />)}</svg>;
}
