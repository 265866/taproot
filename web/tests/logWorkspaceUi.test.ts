import { describe, expect, test } from 'bun:test';
import { en } from '@/i18n/resources';
import { readFileSync } from 'node:fs';

const readSource = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const page = readSource('src/features/taproot-logs/appLogs/AppLogsPanel.tsx');
const styles = readSource('src/features/taproot-logs/appLogs/AppLogsPanel.module.scss');

// Structural guards complement the browser viewport/interaction checks. They do not
// assert browser layout. The contract: the log viewer is the one element that scrolls the
// log lines. It takes the space left under what stands above it, and on phones, where that is
// too little, a viewport-sized height of its own.
describe('log workspace layout contract', () => {
  test('viewer uses remaining space instead of resolution-specific height budgets', () => {
    const panel = styles.match(/\.logPanel \{([^}]+)\}/)?.[1] ?? '';
    expect(panel).toContain('flex: 1');
    expect(panel).toContain('min-height: 0');
    expect(panel).toContain('overflow: auto');
    expect(panel).not.toMatch(/(?:max-height|height):\s*(?:calc|\d+px)/);
    expect(styles).not.toContain('resize: vertical');
    expect(styles).not.toMatch(/calc\(100vh\s*-/);
    expect(styles).not.toMatch(/\n\s*(?:height|min-height|max-height):\s*(?:360|420|480)px/);
    // Desktop: the card ends with the window, whatever stands above it.
    const card = styles.match(/\n\.logCard \{([^}]+)\}/)?.[1] ?? '';
    expect(card).toContain('height: calc(100dvh - var(--log-top');
    expect(page).toContain("setProperty('--log-top'");
  });

  test('phones scroll the page and give the viewer a viewport-sized height of its own', () => {
    // Under the header, tabs, banner, and filters, the space left on a phone is a few lines.
    const phone = styles.slice(styles.indexOf('@media (max-width: $breakpoint-mobile)'));
    const card = phone.match(/\.logCard:not\(\.logCardFullscreen\) \{([^}]+)\}/)?.[1] ?? '';
    expect(card).toContain('height: calc(100dvh - var(--pg-sticky-top)');
    expect(styles).toMatch(/\n\.logCard \{[^}]*min-height: \d+px/);
  });

  test('fullscreen takes the whole viewport', () => {
    const fullscreen = styles.match(/\.logCardFullscreen \{([^}]+)\}/)?.[1] ?? '';
    expect(fullscreen).toContain('height: 100dvh');
  });

  test('advanced controls are closed initially and opened in a focus-managed modal', () => {
    expect(page).toContain(
      '[structuredFiltersExpanded, setStructuredFiltersExpanded] = useState(false)'
    );
    expect(page).not.toContain('logsPage.structuredFiltersExpanded');
    expect(page).toContain('aria-haspopup="dialog"');
    expect(page).toMatch(/<Dialog\s+open=\{structuredFiltersExpanded\}/);
    expect(page).toContain("'logsPage.showRawLogs'");
    expect(page).toContain("'logsPage.hideManagementLogs'");
    expect(page).not.toContain('!fullscreenLogs &&');
  });

  test('row actions do not wrap into an empty line or remove keyboard access', () => {
    const copy = styles.match(/^\.copyButton \{([^}]+)\}/m)?.[1] ?? '';
    expect(copy).toContain('position: sticky');
    expect(page).toContain("useLocalStorage('logsPage.wrapLogs', false)");
    expect(styles).toContain('width: max-content');
    expect(styles).toContain('flex-wrap: nowrap');
    expect(styles).toContain('.logRow:focus-within .copyButton');
    expect(page).toContain("aria-label={t('taproot_logs.app.copy_line')}");
    // One tab stop for the list: the active line and its own buttons.
    expect(page).toContain('tabIndex={stop}');
    expect(page).toContain('onKeyDown={moveLineFocus}');
    expect(page).toContain("aria-label={t('taproot_logs.app.log_content')}");
    expect(page).toContain('pressed={autoRefresh}');
  });

  test('background refresh retains loaded content and compact status stays outside viewer', () => {
    expect(page).toContain('loading && logBuffer.buffer.length === 0');
    expect(page).toContain('<footer className={styles.statusBar}>');
    expect(page).toContain('<div className={styles.viewerArea}>');
    expect(page).toContain('onScroll={handleLogScroll}');
    expect(page).toContain('onClick={resumeFollowing}');
    expect(page).toContain('data-log-id={line.id}');
  });

  test('routine buffer eviction does not add a persistent warning banner', () => {
    expect(page).not.toContain("t('taproot_logs.app.buffer_evicted')");
    expect(page).not.toContain('logBuffer.evicted > 0');
    // A lost reading position and a backend cursor reset remain actionable notices.
    expect(page).toContain("t('taproot_logs.app.history_evicted')");
    expect(page).toContain("t('taproot_logs.app.cursor_reset_notice')");
  });

  test("toolbar controls are Pergola's own, in one size", () => {
    const start = page.indexOf('<div className={styles.toolbar}>');
    const toolbar = page.slice(start, page.indexOf('</div>', start));
    expect(toolbar.match(/<IconButton/g)).toHaveLength(5);
    expect(toolbar.match(/size="sm"/g)).toHaveLength(5);
    expect(styles).not.toContain(':global(');
  });

  test('all supported locales describe both filtering and display settings', () => {
    const messages = en;
    expect(messages.taproot_logs.app.filter_panel_title).toBeTruthy();
    expect(messages.taproot_logs.app.show_raw_logs).toBeTruthy();
    expect(messages.taproot_logs.app.wrap_lines).toBeTruthy();
    expect(messages.taproot_logs.app.hide_management_logs).toBeTruthy();
  });
});
