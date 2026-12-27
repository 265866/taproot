# taproot dashboard

The dashboard taproot serves at `/` on its proxy port. It is a React 19 and TypeScript app, built with Vite into `index.html` and hashed chunks under `assets/`, which the Go server embeds. Its look and its shared parts come from [Pergola](https://github.com/265866/pergola), a React UI library that this repository keeps a pinned copy of; see "Pergola" below.

It started as a fork of the [CLIProxyAPI Management Center](https://github.com/router-for-me/Cli-Proxy-API-Management-Center) and no longer follows it. It has no login page and holds no key: taproot's access guard decides who reaches it. The [repository README](../README.md) and the [documentation](../README.md#documentation) cover taproot itself, and the "Web" and "Dashboard scope" sections of [`internal/taproot/DESIGN.md`](../internal/taproot/DESIGN.md) cover how the server serves the dashboard and what it includes. The dashboard keeps the Management Center's [MIT License](LICENSE).

## Commands

Use Bun; the `packageManager` field in `package.json` pins its version. Keep dependency changes in `bun.lock` and add no other package manager's lockfile.

```sh
bun install --frozen-lockfile
bun run dev      # Vite at http://localhost:5173, proxying to a local taproot
bun run verify   # tests, lint, and the production build
```

- `bun run dev` proxies `/v8`, `/v0`, and `/taproot` to `TAPROOT_DEV_SERVER` (default `http://127.0.0.1:8317`). With the guard off (`access.enabled: false`), nothing injects the management key, so start the server with `MANAGEMENT_PASSWORD=<key>` and set `TAPROOT_DEV_MANAGEMENT_KEY=<key>` for Vite; the proxy adds the header in development only.
- `bun test tests/apiError.test.ts` runs one test file.
- `bun run type-check` covers `src` only, not `tests`.
- `bun run format` formats all of `src`. Several files from the Management Center are not Prettier-clean, so prefer formatting only the files you change.
- `bash ../scripts/taproot/build-web.sh` builds the dashboard and copies it to `internal/taproot/web/dist/`, where the server embeds it.

## What the dashboard talks to

It calls two same-origin APIs and never holds a credential:

- The CLIProxyAPI v8 Management API under `/v8/management`. Taproot's guard admits allowlisted Tailscale callers and injects the management key server-side, so requests carry no `Authorization` header. Do not add v0 fallbacks or legacy config adapters. Plugin resources and custom HTTP extensions keep their backend-declared paths.
- Taproot's own API under `/taproot/api/v1`, through the typed client in `src/services/api/taproot.ts`. Its contract is in `DESIGN.md`.

There is no login page, management-key prompt, or key storage. `src/router/ConnectionGate.tsx` connects once and shows progress, access denied, or server unreachable. `Door.tsx` beside it draws these screens in Pergola's sign-in card. A tailnet device without Admin sees `src/router/RequestAccessScreen.tsx`, which asks for access with `POST /taproot/api/v1/access/request`; while no device has Admin, it sees `src/router/ClaimScreen.tsx` instead, which sends the setup code from taproot's log to `POST /taproot/api/v1/claim`. `src/utils/legacyStorage.ts` deletes keys the Management Center left in localStorage on the same origin.

Removed for good: Quick Start, AI Providers and API-key provider editing, sponsor or affiliate content, Kimi China, Devin, Vertex, SIWC, Config panel API-key editing, non-English locales, and System's "Check for updates" button (it compared taproot's version with CLIProxyAPI's releases). Their backend code stays in the Go tree; only the dashboard drops them.

- Treat the backend as the source of truth. Read the Go code before changing endpoint names, payloads, provider keys, OAuth callback parameters, auth-file semantics, or plugin and config contracts.
- Use `apiClient` from `src/services/api/client.ts` for Management API requests, through domain modules. It centralizes the API prefix, error normalization, and response headers. Use `taprootApi` for taproot endpoints. Components make no ad hoc requests.
- Keep the clients' events: `unauthorized` (a 401 from either client) marks the connection as access denied, `taproot-admin-revoked` (a 403 `not_admin`) reconnects so the gate can ask for access, `server-version-update` carries version and build metadata, and `server-plugin-support-update` carries plugin capability. Plugin routes and nav items stay gated by backend support.
- Normalize backend fields on read and serialize them on write in the API layer (`transformers.ts` and the domain modules), not in UI components.
- `useConfigStore.fetchConfig(forceRefresh?)` caches the full config with a TTL and deduplicates requests in flight. Reuse it, and update or invalidate the cache after a mutation with the store's actions. `invalidate()` forces the next read but keeps the last good config on screen; `clearCache()` with no section also drops it, for a new connection.
- A page joins the strip's Refresh All with `useHeaderRefresh(handler)`. The handler resolves to an outcome (`REFRESH_OK`, `refreshFailed(error)`, `REFRESH_CANCELLED` when the user keeps a draft, or `REFRESH_STARTED` when the page shows its own results) rather than swallowing a failure, so the shell reports what happened. Only the current page layer's handler runs.
- `useUnsavedChangesGuard` asks before in-app navigation, an edited hash, a reload, or a tab close loses a draft. The edited-hash half listens ahead of the router (`installEditedHashGuard` in `App.tsx`).
- Keep stale-request guards (`apiClient.getConnectionRevision()`) around read-modify-write sequences.

## Layout

- `src/features/`: feature-owned pages, components, hooks, types, and logic: `dashboard`, `accounts`, `authFiles` (credential data hooks, the details form, and policy editors under `policy/`), `oauth` (provider sign-in flows), `routing` (OAuth credentials only), `config`, and `plugins`.
- `dashboard` (`#/`) is the home page. `hooks/useDashboardData.ts` runs its one poll and keeps each read's last good data; `model/` holds the pure parts the tests cover (the window and its buckets, formatting, the chart's geometry, the action each Needs-you item offers, the links into other pages, and the first-run steps); `DashboardView` renders a set of reads, so tests render the page without the poll; `components/` draws the verdict, Needs you, Pools, the window's tiles and chart, the failures, and the top lists with Pergola's parts. It links into other pages with query parameters those pages read once: Accounts `?provider=` and `?signIn=`, Access `?focus=<node ID>`, Settings `?section=alerts`, and Request Logs' and Usage's own filters. `src/router/deepLinks.ts` holds the readers each page uses, which the tests check against the Dashboard's links. `src/hooks/useFocusOnArrival.ts` scrolls to and focuses the item such a link names.
- `accounts` (`#/accounts`) is one page for every account. It composes other features rather than owning their logic: the pool charts and ledger from `taproot-quota`, credential actions from `authFiles`, and sign-in from `oauth`. Its `model.ts` joins taproot's accounts with the credential files; once the file list loads, it decides which accounts exist and which are enabled. `#/quota`, `#/auth-files`, and `#/oauth` redirect there (`LEGACY_REDIRECTS` in `src/router/routes.ts`).
- `resets` (`#/resets`) is automatic use of reset grants: one tab per provider in `GET /taproot/api/v1/resets` (only Claude today), with the mode (Off, or Live, which asks first), one status line from the server's plan, the expiry backstop, the resets that can still be used (`resetStacks` in `model.ts` leaves out spent and expired grants) with one card per account and kind, showing how many are left, the one that goes first, and a Hold or Use when out choice saved for every grant on the card, and a **Use now in Accounts** link (`?manage=<auth index>` opens that account's Manage sheet, where resets are redeemed by hand), a collapsed **How it works** with the whole policy, the Advanced settings, and the history. `src/services/api/resets.ts` normalizes the response. Manual redeems claim through `POST /taproot/api/v1/resets/claim`, so the server journals them beside its own.
- `src/features/taproot-{quota,usage,logs,backups,access,settings}/`: taproot's sections. `taproot-access` is the Access page: access requests, tailnet devices with their names and their Proxy and Admin switches, and addresses without Tailscale. `taproot-quota` has no page of its own: Accounts renders its pool charts and ledger. It keeps its pure projection model in `model/` and the live provider adapters in `live/`. `taproot-logs` also holds the application log tail (`appLogs/`, the `?tab=app` tab of `#/request-logs`).
- `src/pages/`: route pages outside the feature layout: System, and the OAuth excluded-model and model-alias editors at `#/routing/oauth-excluded` and `#/routing/oauth-model-alias` (Routing lists the rules).
- `src/components/`, `src/hooks/`, `src/utils/`: shared hooks, utilities, and the few parts of the interface that Pergola has nothing for (see "Visual style"). Feature-specific code stays in its feature.
- `src/services/api/`: API clients, domain endpoints, and backend data normalization.
- `src/stores/`: Zustand state. `useAuthStore` holds the connection state (status, failure reason, server version, plugin support), not credentials.
- `src/App.tsx` sets up the hash router. `src/router/routes.ts` holds the route paths that the route table (`MainRoutes.tsx`), the sidebar, and links share. `src/components/layout/MainLayout.tsx` is the shell, and `navigation.tsx` beside it lists the sidebar's pages.

## Pergola

`vendor/pergola/` is a release of Pergola, unchanged. The Nix build has no network, so the files live here instead of in `node_modules`. `tsconfig.json` and `vite.config.ts` point the import `pergola` at them.

- To take a newer release, run `bun vendor/update-pergola.ts v0.1.1` with its tag. The script replaces the folder and records the tag, the commit, and a checksum in `vendor/pergola/vendored.json`. Then run `bun run verify`: `src/i18n/pergolaLabels.ts` does not compile until every new label has a text. Run `bun scripts/taproot/third-party-notices.ts` too, because the release's license list is in `THIRD_PARTY_NOTICES.md`.
- Do not edit the copy; `tests/pergolaVendor.test.ts` fails when a file in it differs from the release. Fix a fault in Pergola itself, and work around it here until its next release.
- Do not restyle Pergola's `pg-` classes. Its rules sit in the CSS layer `pergola`, so any rule here outside a layer wins over them, wanted or not. `src/styles/app.scss` has the one exception, with its reason.
- Every page's root is `<Page {...usePageFrame()}>` (`src/components/layout/pageFrame.ts`), which fills the strip with the page's name, its stamp, and Refresh All.

## Shell

- **Frame.** `MainLayout.tsx` gives Pergola's `AppShell` the sidebar's groups, its badges, and its footer: the Show emails switch (`src/components/layout/ShowEmailsSwitch.tsx`; see "Account emails"), the version, and the theme button. Ctrl+B (⌘B on a Mac) folds the sidebar to icons, and this browser remembers it. On phones the sidebar is a drawer behind the menu button. The key does nothing in a text field or behind a dialog, which `useSidebarKeyGuard` sees to.
- **Provider.** `AppProvider.tsx` gives every Pergola part the router's links, the words from the catalogs (`src/i18n/pergolaLabels.ts`), the theme's storage key, and the email mask. The mask runs on each text a part is given, so Show emails also changes a toast that is already open.
- **Strip.** The row above every page holds the page's name and, on the right, "updated 8 s ago · refreshes every 30 s" and Refresh All. It is sticky, and `--pg-sticky-top` is where it ends, so a page's own sticky bars sit at `top: var(--pg-sticky-top)`. A page shows when its data loaded with `usePageFreshness(updatedAt, intervalMs)` (`src/hooks/usePageFreshness.ts`); only the current page layer claims the stamp, and leaving the page clears it.
- **Scrolling.** The window scrolls, not a box in the shell. `PageTransition.tsx` animates the page's body under a strip that stands still. Back returns to where a page was left, as far down as the page has loaded by then.
- **Stacking.** Pergola's strip is at z-index 20, its sidebar at 30, the drawer at 50, dialogs at 60, menus at 70, and toasts at 80. A layer of the app's own names the one it belongs to (`var(--pg-z-sticky)`), with a step if it goes between two: the full-screen app log is one below dialogs. A page's sticky bar comes after the strip in the document, so at the strip's z-index it would paint over the strip's buttons; `tests/shellStacking.test.ts` compiles every SCSS file and fails on a sticky bar at or above the strip.
- **Page rail.** A page gives Pergola's `Page` a `rail`, a `RightRail` for what is true right now. In a window at least 1192px wide it stands beside the page, and in a narrower one it follows the headline. Pergola keeps one copy in the document, so focus and state survive the change.
- **Toasts and confirmations.** Call `showNotification` and `showConfirmation` of `useNotificationStore`, from React or outside it. Successes and information leave by themselves; warnings and errors stay until they are closed. Pergola draws both, in `AppNotices.tsx`. Under an open dialog only an error shows as a toast; take `Dialog` from `src/components/common/Dialog.tsx`, not from Pergola, and it shows the others itself. A panel of the page's own that covers something calls Pergola's `useLayer(open)`, as `usePopover` does, so no toast lies over it.
- **Attention.** `src/stores/useAttentionStore.ts` holds what needs the user: a badge per nav item (`{ severity, count?, label }`, drawn as the count or "!"), and a count that puts "● " before the tab title and says the number in the phone menu button's name. `src/stores/useAttentionFeed.ts` fills it: the shell runs `useAttentionFeed` once, which reads `GET /taproot/api/v1/attention` every 30 s while the tab is visible, on each page change, and when credentials change, keeps the last good badges when a read fails, and holds the list in `useAttentionFeedStore` for the Dashboard, so the page never reads it twice. Under `bun run dev`, add `?demo-attention` before the `#` (`http://localhost:5173/?demo-attention#/`) to load the sample in `src/stores/demoAttention.ts` instead; production builds leave it out.

## Text

The UI is English only, and the i18n layer stays: user-facing text, including accessible labels, goes in catalogs.

- Each feature owns `src/i18n/locales/en/<feature>.json`. A file owns its top-level keys (`taproot-usage.json` owns `taproot_usage`), and call sites use `t('taproot_usage.title')`.
- `src/i18n/resources.ts` merges every file in that folder at startup with `import.meta.glob`, so a new file needs no registration. Two files that define the same top-level key throw at startup.
- Shell strings (nav, sidebar, header, theme, connection gate) live in `shell.json`, the words of sections and lists (Retry, Stale, severity words) in `console.json`, the rest of Pergola's own words in `pergola.json`, and strings several features share in `common.json`.
- Tests read the merged catalog with `import { en } from '@/i18n/resources'`. `bunfig.toml` preloads `tests/helpers/viteGlobPlugin.ts`, which expands the same glob under `bun test`, and `tests/helpers/viteDefines.ts`, which stands in for Vite's `define` constants such as `__APP_VERSION__`.

## Build output

The build emits only `index.html` and content-hashed files under `assets/`: JS and CSS chunks, and Pergola's fonts; `scripts/taproot/build-web.sh` refuses anything else. Images stay inlined in the chunks that use them. Fonts stay files, so a browser loads only the ones a page needs. Each route page is its own chunk (`src/router/pageImports.ts`), and `main.tsx` starts loading the current page's chunk before the connection gate answers. React, Pergola, and what at least three chunks share are one file each (`vite.config.ts`): over plain HTTP a browser fetches six files at a time, so many small ones hold back the first request for data. Keep hash routing. Do not edit the generated `dist/` files. The app version, `__APP_VERSION__`, comes from `VERSION`, then a `taproot-v*` git tag, then the package version, and falls back to `dev`.

## Visual style

The dashboard is monochrome and dense: a pure black page where cards are the page color, separated by 1px hairlines, with 13px body text and compact rows. The interface has no hue of its own. A neutral gray marks selection and focus, and the primary button is near-white with black text. Provider and status colors are the only color on the page. There are two themes, `dark` (the default) and `white`, and `auto` follows the system between them. A browser that stored the paper theme, which is gone, gets `white`. `index.html` holds Pergola's theme script, which applies the stored choice before the first paint; `tests/shellTheme.test.ts` fails when it no longer matches the release.

Use Pergola's tokens (`vendor/pergola/theme.css`), not hard-coded colors, sizes, or durations. `src/styles/app.scss` adds the few colors that are taproot's own, and a reset for elements that Pergola does not draw.

- Surfaces: `--pg-page` for the page and what is framed on it, `--pg-surface` for what floats (menus, dialogs, panels), `--pg-hover` and `--pg-fill` for fills, and `--pg-line` and `--pg-line-strong` for hairlines.
- Text: `--pg-text`, `--pg-text-muted`, and `--pg-text-faint`. Each meets WCAG AA on the surfaces it is for, in both themes; `tests/themeContrast.test.ts` enforces it.
- Selection and focus: `--pg-accent` with `--pg-on-accent`, `--pg-accent-soft` for a quiet selection, and `--pg-focus`. They are neutral. A text link needs an underline or a trailing arrow, because it has no color.
- Status: `--pg-ok`, `--pg-warning`, `--pg-danger`, and `--pg-info`, each with `-text`, `-soft`, and `-border`. The bare token is an ink for icons and dots; words use `-text`. Mark state with these, never with a provider color.
- Provider colors: `--provider-claude` and `--provider-codex`, for provider data only. Chart series are Pergola's `--pg-series-1` to `-8`, muted cool hues that keep clear of them, so Claude orange is the only warm series; `tests/usagePalette.test.ts` checks this and the series' separation.
- Type: `--pg-fs-tag` (10.5px), `-small` (11px), `-caption` (11.5px), `-meta` (12px), `-table` (12.5px), `-body` (13px), `-stat` (22px). On a phone, upright or held sideways, tags step up to 11px and captions, meta, and tables to 13px. A field's text is `--pg-fs-input`, 16px on phones and touch screens, because iOS zooms the page for less.
- Touch: on a coarse pointer every control is at least 44px, whatever the width. Pergola's controls are; one of the app's own needs a rule for it, and `tests/touchAndType.test.ts` fails until it is listed there.
- Space: `--pg-space-1` to `--pg-space-7` on a 4px grid, and `--pg-gap` between sections.
- The taproot mark: `src/components/common/TaprootMark.tsx` draws the bare glyph in `--mark-color`. Only the favicon (`src/assets/taprootMark.ts`, repeated in `index.html`) sits on a dark tile.
- `src/styles/variables.scss` has one variable, `$breakpoint-mobile`, because a media query cannot read a token. Vite puts it in front of every SCSS file.

Charts use Recharts. Draw the grid with `ChartGrid` (`src/components/common/ChartGrid.tsx`), which waits for the chart's axes and spares it hundreds of measured labels. Write no `:has()` rule, on any page: with one anywhere, Chromium looks at it again for every label that a chart measures. `tests/shellStacking.test.ts` finds them. On a touch screen no pointer ever leaves a chart, so a chart's readout gets `useTouchReadout` (`src/hooks/useTouchReadout.ts`): it hides the readout 3 seconds after the finger lifts, and at once on a scroll or a touch outside the chart, and leaves mouse hover and keyboard focus alone. A Recharts chart puts the hook's ref on the element around the chart and passes `active={false}` to its `Tooltip` and `activeDot={false}` to its series while the readout is hidden, because `active` alone leaves the dot on a line; a chart that keeps its readout in state passes the hook a function that clears it.

Pergola's README lists its parts. Use one of them before writing a new one. These are the app's own, because Pergola has nothing for them:

- `src/components/TextArea.tsx`: several lines of text or code. It takes its label, hint, and error from a `FormField`, as Pergola's fields do.
- `src/components/icons.tsx`: the icons that Pergola does not have.
- `src/components/excludedModels/`: the picker for models and rules to leave out, used by credentials and the Routing editor.
- `src/components/modelAlias/`: the diagram of model aliases.
- `src/components/common/MaskedValueChip.tsx`: stands in for a filter whose value is a hidden email.
- `src/features/accounts/components/`: `RadioList` (one choice as a stacked list with a tick), `RequestStatusBar` (an account's recent requests), and `AccountCheckbox`.
- `src/hooks/usePopover.ts`: a small panel beside its button that stays open while its choices change, such as Accounts' Projection. Pergola's `Menu` closes at each choice.

Pages choose the phone controls with `useMediaQuery('(max-width: 767.98px)')` (`$breakpoint-mobile`), which answers before the first paint. On a phone a button sums up the choices and opens a `Dialog`, which adds no history entry, so the system back gesture leaves the page. Dialogs and menus carry no Show emails control; the sidebar switch is the only one.

Pergola's dialogs, menus, and lists share one stack, so only the top one handles Escape. A page's own shortcut asks `isLayerOpen()` first. Keep keyboard interaction, accessible names, focus behavior, and reduced-motion handling. For motion, use `--pg-ease`, `--pg-press`, and `--pg-move`, and `prefersReducedMotion` (`src/hooks/motion.ts`) where a script animates.

Code style: 2-space indentation, semicolons, single quotes, ES5 trailing commas, and a 100-character line (`.prettierrc`). Use `unknown` with narrowing for untrusted data rather than `any`, and the `@/` alias for imports from `src`. Components are PascalCase, hooks `useName`, and API modules domain names such as `oauth.ts`. SCSS Modules sit beside their component as `Name.module.scss`.

## Account emails

Emails are hidden by default everywhere. Auth file names carry the email (`claude-<hash>-<email>.json`), and so can error text, logs, bodies, and session IDs. Render any such text through `mask` from `src/hooks/useEmailMask.ts`, including `title`, `aria-label`, and DOM IDs. Text that a part of Pergola is given as a string is masked already, through `AppProvider`. Search, filters, API calls, copy, and download keep the real values. Error text comes from the server, so it is masked too; `tests/emailRedactionErrors.test.ts` scans for unmasked ones.

- A filter field whose value holds an email shows `MaskedValueChip` while emails are hidden. An edit field shows the value masked and read-only until emails are shown (see `AuthFileDetailsForm`).
- A value that can hold an email goes into the URL through `encodeUrlValue` (`src/utils/urlValue.ts`).
- While emails are hidden, a credential's raw JSON under Manage, Advanced settings also hides its tokens, secrets, and keys (`src/features/authFiles/secretMask.ts`). Copy and download keep them.
- The preference lives in `src/stores/usePrivacyStore.ts`. It starts hidden on every page load and is never stored in the browser; keep it out of `persist`, localStorage, sessionStorage, and cookies. The one switch is Show emails in the sidebar's footer: a labelled switch in the open sidebar and the drawer, and the switch alone, with its name and a tooltip, in the folded one. Pages carry no switch of their own; they read the preference through `useEmailMask`. Access masks owners' logins that are emails too; a login such as `alice@github` is not an email and stays readable.

The browser never receives or stores the management key. Keep keys, credentials, auth files, request logs, and backups out of fixtures and screenshots.

## Tests

Tests live in `tests/` as `*.test.ts` and use `bun:test`, with fixtures in `tests/fixtures/` and helpers in `tests/helpers/`. They cover pure logic, React static rendering through `renderToStaticMarkup`, source and contract checks, and real HTTP against `Bun.serve`. Where a behavior needs a DOM, such as focus that must survive a remount, a test registers happy-dom for its own file (`GlobalRegistrator.register()` at the top, `unregister()` in `afterAll`), imports React DOM and the components after that, and stands in for layout and `ResizeObserver` itself, as `tests/dashboardDom.test.ts` does; happy-dom lays nothing out and applies no CSS modules. Neither proves what a browser draws: load a changed page in a browser against a running server too. Server rendering also reads a zustand store's creation state, so a test cannot render a component with store state it set later; test the pieces and the wiring instead, as `tests/shellAttention.test.ts` does.
