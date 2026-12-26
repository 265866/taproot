# Changelog

Versions follow [Semantic Versioning](https://semver.org). Before 1.0, a minor version may break things,
and says so here.

## 0.1.1 - 2026-12-26

### Fixed

- `pergola-theme-check` and `checkTheme()` work in Bun 1.3. That version leaves out calls to a function named
  `declare`, so every color was reported as "not set".

## 0.1.0 - 2026-12-26

The first release.

### Added

- The theme: `--pg-*` tokens for dark and light, six variables an app may set, and shades that follow.
- `pergola-theme-check`, and `checkTheme()` in `pergola/theme-check`.
- `PergolaProvider`: link component, text changes, labels, clock, formats and theme.
- `isLayerOpen()`, `useIsLayerOpen()` and `useLayer()`, for shortcuts that must wait for a dialog.
- A script that sets the theme before the first paint, inline or as a file.
- `static.css` for pages without JavaScript, and `shadcn.css` for shadcn/ui color names.
- Parts: AppShell with Sidebar, SidebarSlot, NavBadge, PhoneNav and SkipLink, Page, RightRail, ThemeSwitch,
  Section, Skeleton, Spinner, Button, IconButton, LinkButton, Link, `useTheme` and `useMediaQuery`.
- Format helpers for numbers, sizes, shares, money, lengths of time, ages and dates, with `useFormat()`.
- RelativeTime, UpdatedAgo and Countdown, which share one clock and set no timer on a server.
- The clock wakes a page only when a text on it changes, and never in a hidden tab.
- `useShortcuts()` and `useShortcutList()`.
- `useClipboard()` and `copyText()`, which also work on plain HTTP and inside dialogs.
- `useUnsavedGuard()`, `confirmLeave()`, `allowLeave()` and `hasUnsaved()`.
- `usePoll()` and `createPollCache()`, with `reload()`, `invalidate()` and `set()`. The answer whose read began last wins, wherever it comes from, and
  nothing from before a write or a sign-out shows after it. A paused part keeps its own screen.
- Parts: Card, Headline, NeedsYouList with `useNeedsYouRuns`, StatusLabel, StatusDot, SeverityTag, Badge,
  Callout, EmptyState, ErrorState, ErrorBoundary, StatTiles, KeyValue, MetaRow, Timeline, ListRow, CodeText,
  CodeBlock, CodeSpans, Collapsible, LineClamp, Progress and Meter.
- The `pg-cover` and `pg-cover-host` classes, for one link that answers for a whole box.
- Parts: PageHeader, RouteFocus, Breadcrumbs, Tabs, SettingsLayout and SignInScreen.
- `Page` takes `icon` and `titleRef`.
- `--pg-tabs-height`, the height of sticky tabs, which `--pg-sticky-top` includes.
- In a folded sidebar, a link without an icon shows the first two letters of its label.
- Parts: FormField with FieldGroup, TextField, NumberField, Select, Combobox, Switch, SegmentedControl,
  SettingRow, SaveBar and CopyButton.
- Parts: Dialog, ConfirmDialog with `confirm()`, Toast with `toast()`, Menu, and ShortcutSheet with Keys.
- `static.css` also styles `pg-field*` and `pg-text-field*`.
- A SegmentedControl that scrolls keeps the chosen option in view and fades where there is more.
- Labels: `blockedOption`, `keyNames`, `keyNamesMac`, `numberTooLarge` and `unsavedChanges`.
- Parts: DataTable with `sortRows()`, FilterBar, SearchField, Pagination and LoadMore.
- Dialogs, menus, selects and comboboxes are the library's own code. React is the only dependency.
- Popups are tested by keyboard, pointer, touch and accessibility tree in Chromium, Firefox and WebKit, with
  `bun run test:popups`.
- `pergola/poll` with `readChanges()`, `shareTabs()` and `useWatched()`, and `pergola/poll-server` with
  `answerPolls()`, for polls that fetch only what changed. A `read` also gets `previous`, the last good data.
  Tabs that share wait for a read that another one has begun.
- What an answer to a poll repeats stays the same object, and a table draws a row again only when what it
  holds has changed. So never change either in place.
- A table of more than 150 rows has `data-settling` for up to a second after it was sorted.
- `pergola-css`, a command that writes only the styles an app uses.
- [LOADING.md](LOADING.md), steps for loading fast on a slow phone.
- `drawPage()` in `pergola/page` draws a page ahead, so the frame comes with the first answer of the server.
  It works under `style-src 'self'`, and `strictMarkup()` does the same for markup that an app's own server
  draws.
- What somebody types or chooses in a drawn page before the script has come reaches the app as it starts.
- `fonts.css`: small copies of Inter and JetBrains Mono, 30 KB for English instead of 85. Their names change
  with what is in them. Until they come,
  the system's font is drawn with their measures, so hardly any text moves.
