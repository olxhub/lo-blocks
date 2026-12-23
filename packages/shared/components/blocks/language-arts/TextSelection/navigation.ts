// packages/shared/components/blocks/language-arts/TextSelection/navigation.ts
//
// Where a movement key goes from one unit. Uses layout, so it takes elements.

/** Index of the destination, `from` if there is nowhere to go, or null if `key` is not a movement key. */
export function destination(units: HTMLElement[], from: number, key: string): number | null {
  const last = units.length - 1;
  switch (key) {
    case 'Home': return 0;
    case 'End': return last;
    case 'ArrowUp': return nearestOnNextLine(units, from, -1);
    case 'ArrowDown': return nearestOnNextLine(units, from, 1);
    case 'ArrowLeft':
    case 'ArrowRight': {
      // Follow the screen: in right-to-left text, left is onward.
      const rtl = getComputedStyle(units[from]).direction === 'rtl';
      const step = (key === 'ArrowRight') !== rtl ? 1 : -1;
      return Math.min(last, Math.max(0, from + step));
    }
    default: return null;
  }
}

/** The horizontally closest unit among those starting on the next line in direction `step`. */
function nearestOnNextLine(units: HTMLElement[], from: number, step: 1 | -1): number {
  // The first rectangle: where the unit starts, if it wraps.
  const startOf = (i: number) => {
    const { left, right, top, bottom } = units[i].getClientRects()[0];
    return { x: (left + right) / 2, y: (top + bottom) / 2, height: bottom - top };
  };
  const here = startOf(from);
  let best = from;
  let line: number | null = null;
  let distance = Infinity;
  for (let i = from + step; i in units; i += step) {
    const { x, y } = startOf(i);
    if ((y - here.y) * step <= here.height / 2) continue;
    line ??= y;
    if (Math.abs(y - line) > here.height / 2) break;
    if (Math.abs(x - here.x) < distance) {
      distance = Math.abs(x - here.x);
      best = i;
    }
  }
  return best;
}
