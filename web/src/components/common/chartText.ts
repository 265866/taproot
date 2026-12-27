/**
 * Recharts measures each label in one hidden element, whose text it replaces. Pergola 0.1.2 has rules
 * such as `:root:has(.pg-dialog)`, for which a browser looks at the whole page again whenever a node
 * comes or goes: on a slow phone 10 ms for each label. So the element is here before Recharts looks
 * for it, and its text changes in the node that it has.
 */
const SPAN_ID = 'recharts_measurement_span';

export function prepareChartText(document: Document) {
  if (document.getElementById(SPAN_ID)) return;
  const text = document.createTextNode(' ');
  const span = document.createElement('span');
  span.id = SPAN_ID;
  span.setAttribute('aria-hidden', 'true');
  span.style.cssText = 'position: absolute; top: -20000px; left: 0; white-space: pre';
  span.append(text);
  Object.defineProperty(span, 'textContent', {
    get: () => text.data,
    set: (value: string) => {
      text.data = value;
    },
  });
  document.body.append(span);
}
