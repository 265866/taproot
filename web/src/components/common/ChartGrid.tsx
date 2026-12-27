import { useLayoutEffect, useState } from 'react';
import { CartesianGrid } from 'recharts';
import { prepareChartText } from './chartText';

// Every chart has a grid, so this runs before the first one measures its labels.
if (typeof document !== 'undefined') prepareChartText(document);

/**
 * A chart's grid lines, drawn once the chart knows its axes, still before the first paint. Recharts
 * learns of an axis after its first draw. A grid drawn then takes every point for a tick and measures
 * a label for each, which was 616 on Accounts.
 */
export function ChartGrid(props: { vertical: boolean; stroke?: string }) {
  const [hasAxes, setHasAxes] = useState(false);
  useLayoutEffect(() => setHasAxes(true), []);
  return hasAxes ? <CartesianGrid {...props} /> : null;
}
