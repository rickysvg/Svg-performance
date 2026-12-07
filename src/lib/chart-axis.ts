/**
 * Equal columns for a report bar chart.
 * The bar center and the day label share one fraction of the width,
 * so Monday sits on M and a Tuesday bar does not land between T and W.
 */
export function chartAxis(count: number) {
  const n = Math.max(1, count);
  const slot = 100;
  const barWidth = Math.max(8, Math.min(28, slot * 0.62));
  return {
    count: n,
    slot,
    width: n * slot,
    height: 132,
    barWidth,
    barX(index: number) {
      return index * slot + (slot - barWidth) / 2;
    },
    centerFraction(index: number) {
      return (index + 0.5) / n;
    },
  };
}
