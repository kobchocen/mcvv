/** Photo count per year, newest year first (year chips of the club profile). */
export function photoYearCounts(photos: readonly { year: number }[]): [number, number][] {
  const counts = new Map<number, number>();
  for (const photo of photos) counts.set(photo.year, (counts.get(photo.year) ?? 0) + 1);
  return [...counts].sort((a, b) => b[0] - a[0]);
}

/**
 * Years shown as chips: the newest `visible` ones, or all of them once expanded. A selected
 * older year always stays visible.
 */
export function chipYears(
  years: readonly number[],
  visible: number,
  expanded: boolean,
  selected: number | null,
): number[] {
  const shown = expanded ? [...years] : years.slice(0, visible);
  if (selected !== null && years.includes(selected) && !shown.includes(selected)) {
    shown.push(selected);
  }
  return shown.sort((a, b) => b - a);
}
