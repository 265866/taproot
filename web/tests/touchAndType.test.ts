/**
 * What a finger and a phone need on every page: 44 px for each control, no text under 11 px, a
 * step up to 13 px for small text, and 16 px in a field, below which iOS zooms the page. Read from
 * the stylesheets, because `bun test` has no layout engine. Pergola draws most controls; the rest
 * are listed here, and a new one fails the test until it is.
 */
import { describe, expect, test } from 'bun:test';
import {
  COARSE,
  HANDHELD,
  PHONE,
  compileStyles,
  declared,
  pergolaStyles,
  readSource,
  rulesOf,
  sourceFiles,
  valueOf,
} from './helpers/styles';

const tokens = pergolaStyles('theme.css');

describe('44 px on a touch screen', () => {
  test('a control of Pergola takes the size of a finger from one token', () => {
    expect(valueOf(declared(tokens, ':root'), '--pg-touch')).toBe('44px');
    const controls: [string, string, string[]][] = [
      ['controls/Button', '.pg-button:not([data-variant="link"])', ['min-height']],
      ['controls/SegmentedControl', '.pg-segments .pg-segment', ['min-width', 'min-height']],
      ['controls/Select', '.pg-select-trigger[data-size="sm"]', ['min-height']],
      ['controls/Select', '.pg-select-popup .pg-select-option', ['min-height']],
      ['controls/Combobox', '.pg-combobox-box[data-size]', ['min-height']],
      ['controls/Combobox', '.pg-combobox-option', ['min-height']],
      ['controls/Menu', '.pg-menu-item', ['min-height']],
      ['controls/TextField', '.pg-text-field[data-size="sm"]', ['min-height']],
      ['controls/Switch', '.pg-switch-row', ['min-height']],
      ['content/Collapsible', '.pg-collapsible-toggle', ['min-height']],
      ['table/SearchField', '.pg-search[data-size]', ['min-height']],
      ['layout/Tabs', '.pg-tab', ['min-width', 'min-height']],
      ['layout/Sidebar', '.pg-nav-link', ['min-height']],
    ];
    for (const [file, selector, properties] of controls) {
      const rule = declared(pergolaStyles(`src/${file}.css`), selector, COARSE);
      for (const property of properties) {
        expect({ selector, property, value: valueOf(rule, property) }).toEqual({
          selector,
          property,
          value: 'var(--pg-touch)',
        });
      }
    }
    // An icon button stays small and answers around itself.
    const icon = pergolaStyles('src/controls/IconButton.css');
    for (const [selector, size] of [
      ['.pg-icon-button', '--pg-control'],
      ['.pg-icon-button[data-size="sm"]', '--pg-control-sm'],
    ]) {
      expect(valueOf(declared(icon, selector, COARSE), '--pg-icon-button-reach')).toBe(
        `calc((var(--pg-touch) - var(${size})) / 2)`
      );
    }
  });

  test("a button that looks like a link and the sidebar's name answer in 44 px too", () => {
    const app = compileStyles('styles/app.scss');
    const sidebar = pergolaStyles('src/layout/Sidebar.css');
    expect(valueOf(declared(sidebar, '.pg-brand::after', COARSE), 'inset')).toBe('-9px 0');
    const link = declared(
      pergolaStyles('src/controls/Button.css'),
      '.pg-button[data-variant="link"]::after',
      COARSE
    );
    expect(valueOf(link, 'inset-block')).toBe(
      'var(--pg-button-reach, calc(50% - var(--pg-touch) / 2))'
    );
    expect(valueOf(declared(app, '.pg-button[data-variant=link]', COARSE), 'z-index')).toBe('1');
    const cell = declared(
      compileStyles('features/taproot-usage/tableLink.module.scss'),
      '.link',
      COARSE
    );
    expect(valueOf(cell, 'padding-block')).toBe('calc((44px - 1lh) / 2)');
    expect(valueOf(cell, 'min-width')).toBe('44px');
  });

  // Each file that draws a control of its own, and what makes it 44 px.
  const own: Record<string, { styles: string; rules: [string, string, string, string?][] }> = {
    'components/TextArea.tsx': {
      styles: 'components/TextArea.module.scss',
      rules: [['.area', 'min-height', 'var(--pg-touch)']],
    },
    'components/excludedModels/ExcludedModelRuleChip.tsx': {
      styles: 'components/excludedModels/ExcludedModelRuleChip.module.scss',
      rules: [['.remove::after', 'inset', '-12px']],
    },
    'components/excludedModels/ExcludedModelsPicker.tsx': {
      styles: 'components/excludedModels/ExcludedModelsPicker.module.scss',
      rules: [
        ['.trigger', 'min-height', 'var(--pg-touch)'],
        ['.row', 'min-height', 'var(--pg-touch)'],
      ],
    },
    'components/modelAlias/ModelMappingDiagramColumns.tsx': {
      styles: 'components/modelAlias/ModelMappingDiagram.module.scss',
      rules: [
        ['.providerItem .collapseBtn', 'width', '44px'],
        ['.providerItem .collapseBtn', 'height', '44px'],
      ],
    },
    'features/accounts/components/AccountCheckbox.tsx': {
      styles: 'features/accounts/AccountsPage.module.scss',
      // 22 px and 11 px on each side.
      rules: [['.select', 'padding', '11px']],
    },
    'features/accounts/components/RadioList.tsx': {
      styles: 'features/accounts/components/RadioList.module.scss',
      rules: [
        ['.boxed .option', 'min-height', '44px', ''],
        ['.popover .option', 'min-height', '44px'],
      ],
    },
    'features/authFiles/components/AuthFileModelsList.tsx': {
      styles: 'features/authFiles/components/AuthFileModelsList.module.scss',
      rules: [['.item', 'min-height', 'var(--pg-touch)']],
    },
    'features/authFiles/policy/AliasEntriesEditor.tsx': {
      styles: 'features/authFiles/policy/AliasEntriesEditor.module.scss',
      rules: [['.checkbox', 'min-height', 'var(--pg-touch)']],
    },
    'features/config/components/blocks/PluginStoreAuthEditor.tsx': {
      styles: 'features/config/components/blocks/Blocks.module.scss',
      rules: [['.checkbox', 'min-height', 'var(--pg-touch)']],
    },
    'features/plugins/PluginStorePage.tsx': {
      styles: 'features/plugins/PluginStorePage.module.scss',
      rules: [['.checkbox', 'min-height', 'var(--pg-touch)']],
    },
    'features/routing/components/MemberCard.tsx': {
      styles: 'features/routing/components/MemberCard.module.scss',
      rules: [
        ['.handle', 'width', '44px'],
        ['.handle', 'height', '44px'],
      ],
    },
    'features/routing/components/PolicyPanel.tsx': {
      styles: 'features/routing/RoutingPage.module.scss',
      rules: [['.strategy', 'min-height', 'var(--pg-touch)']],
    },
    'features/taproot-logs/components/BodyViewer.tsx': {
      styles: 'features/taproot-logs/components/BodyViewer.module.scss',
      rules: [['.eventToggle', 'min-height', '44px']],
    },
    'pages/SystemPage.tsx': {
      styles: 'pages/SystemPage.module.scss',
      rules: [['.tap', 'padding-block', 'calc((44px - 1lh) / 2)']],
    },
  };
  // A tile's button covers the tile; a file field is hidden; a diagram's point is not pressed; and
  // lines of a log and of a JSON tree stay as dense as text.
  const without = [
    'components/modelAlias/ModelMappingDiagramContextMenu.tsx',
    'features/accounts/AccountsPage.tsx',
    'features/accounts/components/AddAccount.tsx',
    'features/oauth/components/ProviderTile.tsx',
    'features/taproot-logs/appLogs/AppLogsPanel.tsx',
    'features/taproot-logs/components/JsonTree.tsx',
  ];

  test('every control that Pergola does not draw is listed here', () => {
    const drawing = sourceFiles('.tsx').filter((path) =>
      /<(button|select|textarea|input)\b/.test(readSource(path))
    );
    expect(drawing).toEqual([...Object.keys(own), ...without].sort());
  });

  for (const [file, { styles, rules }] of Object.entries(own)) {
    test(`${file.split('/').pop()}: ${rules.map(([selector]) => selector).join(', ')}`, () => {
      const css = compileStyles(styles);
      for (const [selector, property, value, media = COARSE] of rules) {
        expect({
          selector,
          value: valueOf(declared(css, selector, media), property),
        }).toEqual({ selector, value });
      }
    });
  }

  test('the masked search keeps the height of the field it replaces', () => {
    const css = compileStyles('features/taproot-quota/components/Ledger.module.scss');
    // The field's border is no part of its input, which a finger has to meet.
    expect(valueOf(declared(css, '.search', COARSE), '--pg-touch')).toBe('46px');
    expect(valueOf(declared(css, '.search[data-masked]', COARSE), 'min-height')).toBe(
      'var(--pg-touch)'
    );
  });
});

describe('small text', () => {
  test('the sizes of small text step up to 13 px on a phone, and tags to 11 px', () => {
    const phone = declared(tokens, ':root', HANDHELD);
    for (const name of ['caption', 'meta', 'table']) {
      expect(valueOf(phone, `--pg-fs-${name}`)).toBe('13px');
    }
    expect(valueOf(phone, '--pg-fs-tag')).toBe('11px');
    expect(valueOf(declared(tokens, ':root'), '--pg-fs-small')).toBe('11px');
  });

  test('no text is under 11 px on a phone', () => {
    // The traffic chart's labels, which the next test reads.
    const chart = ['.tick', '.rateTick', '.nowLabel', '.dayLabel'];
    const small = sourceFiles('.module.scss').flatMap((path) =>
      rulesOf(compileStyles(path))
        .filter((rule) => Number.parseFloat(valueOf(rule.body, 'font-size') ?? '99') < 11)
        .flatMap((rule) => rule.selectors)
    );
    expect(small.filter((selector) => !chart.includes(selector))).toEqual([]);
  });

  test('the traffic chart is read at 11 px, upright or sideways', () => {
    const css = compileStyles('features/dashboard/components/TrafficChart.module.scss');
    for (const selector of ['.tick', '.rateTick', '.nowLabel', '.dayLabel']) {
      expect(valueOf(declared(css, selector, HANDHELD), 'font-size')).toBe('11px');
    }
  });

  test('what a ledger row and a quota card say beside their numbers takes the step', () => {
    const steps = ['caption', 'meta', 'table'].map((name) => `var(--pg-fs-${name})`);
    const cases: [string, string[]][] = [
      ['features/taproot-quota/components/Ledger.module.scss', ['.cellFoot', '.cellLabel']],
      ['features/taproot-usage/Usage.module.scss', ['.note', '.legend', '.multipleHead']],
      ['features/accounts/components/RequestStatusBar.module.scss', ['.statusRate']],
    ];
    for (const [file, selectors] of cases) {
      const css = compileStyles(file);
      for (const selector of selectors) {
        expect(steps).toContain(valueOf(declared(css, selector), 'font-size') ?? selector);
      }
    }
    const rate = compileStyles('features/accounts/components/RequestStatusBar.module.scss');
    expect(
      valueOf(declared(rate, '.statusBar[data-compact] .statusRate', HANDHELD), 'font-size')
    ).toBe('13px');
    const quota = compileStyles('features/taproot-quota/live/components/QuotaBody.module.scss');
    for (const selector of ['.quotaModel', '.quotaMeta', '.quotaAmount', '.codexPlanItem']) {
      expect(valueOf(declared(quota, selector, PHONE), 'font-size')).toBe('13px');
    }
  });
});

describe('fields', () => {
  test('get 16 px on phones and touch screens, so iOS does not zoom on focus', () => {
    expect(valueOf(declared(tokens, ':root', `${PHONE}, ${COARSE}`), '--pg-fs-input')).toBe('16px');
    const fields: [string, string][] = [
      ['src/controls/TextField.css', '.pg-text-field'],
      ['src/controls/Combobox.css', '.pg-combobox-input'],
      ['src/table/SearchField.css', '.pg-search-input'],
    ];
    for (const [file, selector] of fields) {
      const size = valueOf(declared(pergolaStyles(file), selector), 'font-size');
      expect({ selector, size }).toEqual({ selector, size: 'var(--pg-fs-input)' });
    }
    // The small one too, which is where its smaller text would win.
    const list = pergolaStyles('src/controls/Select.css');
    for (const selector of ['.pg-select-trigger', '.pg-select-trigger[data-size="sm"]']) {
      expect(valueOf(declared(list, selector, COARSE), 'font-size')).toBe('var(--pg-fs-input)');
    }
    expect(
      valueOf(declared(compileStyles('components/TextArea.module.scss'), '.area'), 'font-size')
    ).toBe('var(--pg-fs-input)');
  });

  test('no page makes a field smaller', () => {
    const smaller = sourceFiles('.module.scss').flatMap((path) =>
      rulesOf(compileStyles(path))
        .filter((rule) => rule.selectors.some((s) => /(^|[\s>])(input|textarea|select)\b/.test(s)))
        .filter((rule) => {
          const size = valueOf(rule.body, 'font-size');
          return size !== undefined && !(Number.parseFloat(size) >= 16);
        })
        .map((rule) => `${path} ${rule.selectors}`)
    );
    expect(smaller).toEqual([]);
  });
});
