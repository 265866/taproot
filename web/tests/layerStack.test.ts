import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// Pergola keeps the one stack; `appFrameDom.test.ts` opens its dialog over an older one.
describe('dialog layer stack', () => {
  // A confirmation over the Manage sheet: Escape must close the confirmation only. Both listen on
  // the document, so each must ask whether it is on top before handling Escape or Tab.
  test('Sheet and Modal handle keys only as the top layer', () => {
    for (const file of ['src/components/ui/Sheet/Sheet.tsx', 'src/components/ui/Modal.tsx']) {
      const source = readFileSync(file, 'utf8');
      expect(source).toContain('useTopLayer(open)');
      expect(source).toMatch(/if \(!isTop\(\)\) return;\s*\n\s*if \(event\.key === 'Escape'\)/);
    }
  });
});

// Sheet and Modal re-run their open/close effect when `startClose` changes. A caller passing a new
// onClose each render (an inline arrow) used to cancel the close animation mid-way, so the
// sheet stayed open after "Discard changes". The close path must not depend on onClose's identity.
test('the close animation does not restart when the caller re-renders', () => {
  for (const file of ['src/components/ui/Sheet/Sheet.tsx', 'src/components/ui/Modal.tsx']) {
    const source = readFileSync(file, 'utf8');
    const startClose = source.slice(source.indexOf('const startClose = useCallback('));
    const body = startClose.slice(0, startClose.indexOf('\n  );') + 5);
    expect(body).toContain('onCloseRef.current()');
    expect(body).toMatch(/\},\s*\[\]\s*\);/);
  }
});
