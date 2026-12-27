/**
 * Recharts measures each label in one hidden element, whose text it replaces with a new node each
 * time. This element is here before Recharts looks for it, and its text changes in the node that it
 * has. On a slow phone that shows a page with charts about 0.1 seconds sooner on a later visit.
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
