# Pergola

React parts that give several dashboards one layout and one look. An app picks its own accent color and
keeps its own router, data and server.

- React 19 and TypeScript, shipped as source. There is no build step to run.
- Plain CSS in one cascade layer, with `pg-` class names.
- Dark, light, or whatever the system uses. The dark page is pure black.
- Works under `style-src 'self'`, makes no requests, and loads in an engine without a browser. Markup that a
  server draws needs [one more step](#drawn-on-a-server).
- No dependency but React. Dialogs, menus, lists and toasts are the library's own, and are tested by keyboard,
  pointer, touch and accessibility tree in Chromium, Firefox and WebKit.

> **Before 1.0**, a minor version may change the API. [CHANGELOG.md](CHANGELOG.md) says what changed.

## Install

```sh
bun add github:265866/pergola#v0.1.5
```

React 19 and `react-dom` are peer dependencies.

## Use

Import the styles once, from the app's own CSS:

```css
@import "pergola/layers.css";
@import "pergola/styles.css";
```

```tsx
import { AppShell, Page, PergolaProvider, Section } from "pergola";

const nav = [
  { label: "Overview", href: "/", icon: <OverviewIcon /> },
  { label: "Alerts", href: "/alerts", icon: <BellIcon /> },
];

export function App() {
  const path = usePath();
  return (
    <PergolaProvider link={AppLink}>
      <AppShell brand="Lookout" nav={nav} currentPath={path} version="v0.3.0">
        <Page title="Overview" updatedAt={updatedAt} onRefresh={reload}>
          <Section title="Items" count={items.length}>
            …
          </Section>
        </Page>
      </AppShell>
    </PergolaProvider>
  );
}
```

`AppLink` is the app's router link. It gets `href`, `scroll` ("top" or "keep") and every anchor
attribute, and must render one `<a>`:

```tsx
import type { LinkProps } from "pergola";

function AppLink({ scroll = "top", href, ...rest }: LinkProps) {
  return <RouterLink to={href} keepScroll={scroll === "keep"} {...rest} />;
}
```

`PergolaProvider` also takes `formatText` (to hide email addresses, for example), `labels`, `now` for a
server's clock, `locale`, `timeZone`, `hour12`, `byteUnit` and `theme`.

### Only the styles an app uses

`styles.css` has every part. `pergola-css` writes a file with only the parts an app imports, and the classes
it writes by hand. A page with a table needs about three quarters of it, and a plain page less than half.

```sh
bun node_modules/pergola/css-cli.ts src --out src/pergola.css
```

Import `./pergola.css` in place of `pergola/styles.css`, and run the command before each build. In CI, add
`--check`, which fails when the file is out of date. It finds a class only where it is written out whole.

### Fonts

The theme names Inter and JetBrains Mono, and falls back to the system's fonts. `fonts.css` brings small
copies of both: 30 KB for English text, and 21 KB more only on a page with accented letters.

```css
@import "pergola/fonts.css";
```

Vite needs nothing more. Bun writes fonts into the stylesheet, where a strict policy blocks them, so leave
them out with `--external '*.woff2'` and copy `node_modules/pergola/fonts` to a `fonts` folder beside the
built stylesheet. A font that changes in a release gets another name, so a server may let browsers keep the
files for good.

Until a font has come, the page draws the system's with the same widths and heights, so hardly a line moves.

An app that wants no font download leaves the line out. An app that already serves the full fonts under
the names "Inter Variable" and "JetBrains Mono Variable" can delete them.

### With Tailwind

The first import settles the order, so the app's utility classes win over Pergola and Tailwind's reset
does not.

```css
@import "pergola/layers.css";
@import "tailwindcss";
@import "pergola/styles.css";

@custom-variant dark (&:where([data-pg-mode="dark"] *));
```

With Vite this is all. With Bun, the shades of the library turn into solid colors: Tailwind 4 writes a stand-in before
each `color-mix()`, which is its first color alone, and Bun keeps only that where a rule has several. Two ways around it:

- With `bun-plugin-tailwind`, leave the third import out, and put it in a file of its own, such as `pergola.css`. Link
  that after Tailwind's: `<link rel="stylesheet" href="./pergola.css">`. The plugin leaves it alone. The file that
  `pergola-css` writes can be linked the same way.
- In a build that calls Tailwind's `compile()` itself, give that `polyfills: 1`. It keeps the stand-ins for `@property`
  and leaves out those for `color-mix()`, which every browser that the library supports has.

If the app has a reset or element styles outside a layer, they beat every layer. Put them in one:
`@import "./old.css" layer(base);`.

Apps that also use shadcn/ui components can import `pergola/shadcn.css`, which gives shadcn's color
names Pergola's colors.

## Theme

Every variable is optional. Set them on `:root`, outside any layer. The first value is for light.

```css
:root {
  --pg-accent: light-dark(#5b45d6, #8b7dff);
  --pg-on-accent: light-dark(#ffffff, #000000);
  --pg-page: light-dark(#f8f7fc, #000000);
}
```

| Variable            | What it colors                                                             |
| ------------------- | -------------------------------------------------------------------------- |
| `--pg-accent`       | Main button, selected page, switches, focus ring, links, first chart color |
| `--pg-on-accent`    | Text and icons on the accent                                               |
| `--pg-secondary`    | Counts, tags, information, second chart color                              |
| `--pg-on-secondary` | Text and icons on the secondary                                            |
| `--pg-page`         | Page background                                                            |
| `--pg-surface`      | Menus and dialogs                                                          |

Hover, soft and border shades follow. Everything else is fixed.

Check a theme in CI:

```sh
bun node_modules/pergola/theme-check-cli.ts src/theme.css
```

It fails when text or an icon is too faint in either mode, when the dark page is not pure black, or when
a variable is fixed or misspelled. It warns when the accent looks like a status color. `--verbose` prints
every pair. The same check is a function, `checkTheme(css)`, in `pergola/theme-check`.

### Dark and light

`<html data-theme="dark | light | auto">` holds the choice, and `data-pg-mode` holds what is on screen.
To avoid a flash, set them before the first paint. Either serve the file:

```html
<script src="/theme-init.js" data-key="app.theme" data-default="dark"></script>
```

or put `themeScript({ storageKey: "app.theme" })` from `pergola/theme-script` in an inline `<script>`.
The text never changes for the same options, so a policy can allow it by hash. A Vite config runs in Node, which reads
no TypeScript from `node_modules`, so take the text of `node_modules/pergola/theme-init.js` there. Give the provider the same
key: `<PergolaProvider theme={{ storageKey: "app.theme" }}>`.

## Fetching less

`usePoll` skips hidden tabs and draws only what an answer changed. The rest needs the app's help, and
each step works without the others. `pergola/poll` is for the browser and `pergola/poll-server` for any
JavaScript server.

**Answer "not changed", or only the changes.** Seventy rows that did not change then cost 94 bytes
instead of 1,029, headers included, and one changed row about 250.

```ts
// In the app
import { usePoll } from "pergola";
import { readChanges } from "pergola/poll";

const read = readChanges<Overview>((request) => fetch("/api/overview", request));
const poll = usePoll({ key: "overview", read, every: 15_000 });

// On the server
import { answerPolls } from "pergola/poll-server";

const answer = answerPolls();
const { status, headers, body } = answer({
  key: `overview:${user.id}`, // Two people never share a key.
  data: await readOverview(user),
  ifNoneMatch: request.headers.get("If-None-Match"),
  accept: request.headers.get("Accept"),
});
return new Response(body, { status, headers });
```

With a server in another language, an `ETag` and a 304 are enough. Leave out what changes by itself, such
as the time of the answer, or no two answers are ever the same.

**Read once for all tabs.** One tab reads and the others follow. Pass the shared cache to each `usePoll`, and
call what `shareTabs()` returns when the person signs out.

```ts
import { createPollCache, usePoll } from "pergola";
import { shareTabs } from "pergola/poll";

const cache = createPollCache();
const stopSharing = shareTabs(cache, user.id); // Two people never share a name.
// In each part
const poll = usePoll({ key: "overview", read, every: 15_000, cache });
```

**Slow down when nobody looks.** `every: useWatched() ? 15_000 : 120_000`. It reads at once when somebody
comes back.

**Compress.** Send API answers with Brotli or gzip: a table of 500 rows shrinks to about a tenth.

## Loading fast

[LOADING.md](LOADING.md) has the steps for an app and its server that make the first visit fast on a slow
phone: caching, fewer styles, data before script, and the frame in the first answer.

## Drawn on a server

React writes some styles into the markup, such as the widths of a table's columns, and `style-src 'self'`
refuses those. `drawPage()` in [LOADING.md](LOADING.md) takes care of it. An app that draws its pages with
`renderToString` on a server of its own passes them through `strictMarkup()`:

```tsx
import { strictMarkup } from "pergola/page";
import { renderToString } from "react-dom/server";

const { markup, script, hash } = strictMarkup(renderToString(<App />));
const body = `<div id="root">${markup}</div>${script}`;
const policy = `script-src 'self' ${hash}; style-src 'self'`;
```

The short script sets those styles before the first paint. It is the same for every page, and so is its
hash. Give the provider `serverNow` and `timeZone`, or a time may read differently on the server.

## Pages without JavaScript

`pergola/static.css` is one file with the theme and the styles of buttons, fields, callouts and sign-in
cards, and of running text. Link it, or put it inline.

```html
<button class="pg-button" data-variant="primary" data-size="md">
  <span class="pg-button-label">Sign in</span>
</button>
```

For documentation, `pg-prose` styles the plain elements inside it that have no class: headings, lists, code, tables.
So text made from Markdown needs no more than this around it. `data-page` puts it in the middle of the page, and
`pg-prose-wide` lets a wide table scroll by itself:

```html
<main class="pg-prose" data-page>
  <h1>Reading the numbers</h1>
  <p>Ask with <code>GET /api/items</code>, and send the key you were given.</p>
  <div class="pg-prose-wide" role="region" aria-label="Fields" tabindex="0">
    <table>
      <thead>
        <tr><th>Field</th><th>What it holds</th></tr>
      </thead>
      <tbody>
        <tr><th scope="row"><code>name</code></th><td>The item's name.</td></tr>
      </tbody>
    </table>
  </div>
</main>
```

## Copy instead of install

A build that cannot install from GitHub can keep a copy of a release. Copy the folder, its `package.json` too, and
point an alias at it. Import paths stay the same. TypeScript and Bun read it from `tsconfig.json`. In an app that
`create-vite` made, add the same `paths` to `tsconfig.app.json`:

```json
{
  "compilerOptions": {
    "paths": { "pergola": ["./vendor/pergola"], "pergola/*": ["./vendor/pergola/*"] }
  }
}
```

Vite needs it in `vite.config.ts` too:

```ts
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: { alias: { pergola: fileURLToPath(new URL("./vendor/pergola", import.meta.url)) } },
});
```

The commands are files in the copy: `bun vendor/pergola/css-cli.ts src --out src/pergola.css` and
`bun vendor/pergola/theme-check-cli.ts src/theme.css`.

A test that builds the app with `Bun.build`, in Bun 1.3 and with the library linked into the project as in a workspace,
says `Could not resolve: "#late/menu"`. Run it as `bun test ./tests/build.test.ts`, with `./`. Without that, `bun test` looks
through the project first, and Bun 1.3 then no longer finds some files. Bun 1.4 does, and so does `bun build` in both.

## Develop

```sh
bun install
bunx playwright-core install chromium-headless-shell
bun run gallery   # every part in every state, at http://127.0.0.1:4600
bun run verify    # every check, the same as CI
```

[CONTRACT.md](CONTRACT.md) describes every part. [AGENTS.md](AGENTS.md) has the rules for changing one.

## License

[MIT](LICENSE). The design started from an MIT-licensed dashboard by Router-For.ME, whose copyright line the
license keeps. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) has the licenses of the icons and fonts.
