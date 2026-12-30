import { useEffect } from 'react';
import { calm } from './hooks.ts';

// The keyboard of a phone takes half of the screen, and what is left of the page
// is only as tall as the rest: the menu would lie in the middle of it. While
// something is typed the menu steps aside, and the page moves up as far as it
// takes to see the field and what there is to pick under it.

const TYPED = 'input:not([type=date], [type=time], [type=file]), textarea';
/** Anything that takes less than this is no keyboard, but the bars of a browser. */
const KEYS = 120;
/** Between the last of it and the keyboard. */
const GAP = 14;

const typedIn = (): HTMLElement | null => (document.activeElement?.matches(TYPED) ? document.activeElement as HTMLElement : null);

/** Closes the keyboard: what was typed is done with. */
export const putAway = () => typedIn()?.blur();

/** Scrolls until the card a field is in, or the field and the choices right under it, can be seen. */
function show(field: HTMLElement) {
  const scroller = field.closest('.page, .sheet-in');
  if (!scroller) return;
  const seen = window.visualViewport, part = scroller.getBoundingClientRect(), lid = scroller.querySelector('.sticky')?.getBoundingClientRect().top;
  const from = Math.max(part.top + (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0), seen?.offsetTop ?? 0);
  const to = Math.min(part.bottom, lid ?? Infinity, seen ? seen.offsetTop + seen.height : innerHeight) - GAP;
  const card = field.closest('.ask'), under = (field.closest('.split-row') ?? field).nextElementSibling;
  const top = (card ?? field).getBoundingClientRect().top, bottom = (card ?? (under?.matches('.scroll-row') ? under : field)).getBoundingClientRect().bottom;
  // Where not all of it fits, the field itself comes first.
  const by = Math.min(bottom > to ? bottom - to : Math.min(0, top - from), field.getBoundingClientRect().top - from);
  if (Math.abs(by) >= 1) scroller.scrollBy({ top: by, behavior: calm() ? 'auto' : 'smooth' });
}

/** Marks the page with `data-typing` while the keyboard of a phone is open, and keeps the field in sight. */
export function useTyping() {
  useEffect(() => {
    if (!matchMedia('(pointer: coarse)').matches) return;
    let wide = 0, tall = 0, opened = false, later = 0;
    const look = () => {
      const field = typedIn(), height = Math.min(innerHeight, window.visualViewport?.height ?? Infinity);
      if (wide !== innerWidth) { wide = innerWidth; tall = 0; }
      tall = Math.max(tall, height);
      const open = height < tall - KEYS;
      // From the tap on, and not only when the keyboard is there. Some can be put away while the field stays chosen.
      document.documentElement.toggleAttribute('data-typing', !!field && (open || !opened));
      opened = !!field && (opened || open);
      if (field && open) show(field);
    };
    // The page may take its new size a little after it was told.
    const soon = () => { look(); clearTimeout(later); later = setTimeout(look, 300); };
    // What there is to pick changes with each letter.
    const typed = () => requestAnimationFrame(look);
    look();
    document.addEventListener('focusin', soon);
    document.addEventListener('focusout', soon);
    document.addEventListener('input', typed);
    window.addEventListener('resize', soon);
    window.visualViewport?.addEventListener('resize', soon);
    return () => {
      clearTimeout(later);
      document.removeEventListener('focusin', soon);
      document.removeEventListener('focusout', soon);
      document.removeEventListener('input', typed);
      window.removeEventListener('resize', soon);
      window.visualViewport?.removeEventListener('resize', soon);
    };
  }, []);
}
