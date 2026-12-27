# Loading fast on a slow phone

What an app and its server can do beyond using the library. Each step works without the others, and a
browser that lacks one loads the page as before.

The times are for a dashboard with 70 rows on a phone with a slow processor, 1.5 Mbit/s and 0.56 seconds
for each request. On such a phone the requests that wait for each other cost more than the bytes.

With steps 1 to 6, measured seven times each way, the first paint comes at 0.75 seconds instead of 2.0 and
the data at 2.1 instead of 2.7. A later visit shows its data at 0.9 seconds instead of 1.5.

| Step                                   | What changes                                             |
| -------------------------------------- | -------------------------------------------------------- |
| 1. Compress ahead, keep files for good | The base for the rest                                    |
| 2. `pergola-css` and `fonts.css`       | Up to 60 KB less on a first visit                        |
| 3. Ask for the data in the page        | Data half a second sooner on a first visit               |
| 4. Files that outlast a release        | 1.5 KB of script after a small release, instead of 87 KB |
| 5. `drawPage`                          | The frame at 0.7 seconds instead of 2.0                  |
| 6. Keep the last data                  | Data half a second sooner on a later visit               |
| 7. The last release as a dictionary    | 0.1 KB of script after a small release, in Chrome        |
| 8. A start in short turns              | Input waits for 28 ms on a first visit instead of 107    |

## 1. Compression and caching

Compress built files once, at the strongest level (brotli 11), and serve those. Send
`cache-control: public, max-age=31536000, immutable` for files with a hash in their name, and `no-cache` with
an `etag` for the page and for data, so that what has not changed is a short "304".

## 2. Fewer styles and smaller fonts

See the README. A page without `fonts.css` uses the system's font and downloads none.

Bun rewrites modern CSS for old browsers, which this library does not support. Build the stylesheet by itself with
`--target bun`, which leaves it as it is: 1 KB less to download, and a fifth less to read.

## 3. Data before script

Without this, the browser reads the page, then the script, and only then asks for data. One line in
`<head>` asks for it at once:

```html
<link rel="preload" as="fetch" crossorigin href="/api/overview" />
```

The app's own `fetch("/api/overview")` then takes that answer. Check in the browser's network list that
only one request goes out. The address must be the same to the letter, and
the request a plain GET without headers of its own, or the browser reads it twice. A server that knows the
page can send the same as a header: `Link: </api/overview>; rel=preload; as=fetch; crossorigin`.

## 4. Files that outlast a release

React and Pergola change rarely, an app often. With one file, each release downloads all of it again.
For Vite 8:

```js
export default {
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules\/(?:react|react-dom|scheduler)\//, priority: 2 },
            { name: "pergola", test: /node_modules\/pergola\//, tags: ["$initial"], priority: 1 },
          ],
        },
      },
    },
  },
};
```

`tags` takes only what the page starts with. Without it, the file would also hold the parts that step 8 leaves for
later. It costs 1.2 KB on the first visit. Load pages that few people open with `React.lazy`.

Bun has no such groups. With `splitting: true`, it puts what two entries share in a file of its own. So give
the build a second small page as an entry, one with only the frame, and the frame's file stays the same
from one release to the next. Do not pair the first page with one that has every control, or the first
visit downloads those too.

Keep the files of the last release on the server for a while, for tabs that are still open.

## 5. The frame in the first answer

`drawPage` draws the app at build time, as it looks before its data comes, and puts the styles and the theme
script in the page. The browser paints after one request. The script then takes over what is there.

```tsx
import { drawPage } from "pergola/page";

const { html, hashes } = await drawPage({
  app: <App />,
  title: "Overview",
  css: await Bun.file("dist/assets/app.css").text(),
  scripts: ["/assets/app.js", "/assets/react.js", "/assets/pergola.js"],
  data: ["/api/overview"],
  theme: { storageKey: "app.theme" },
});
```

- Addresses in the styles have to start with a slash, because the page has another address than the
  stylesheet had. `drawPage` refuses others. Vite writes them so. With Bun and the fonts left out of the
  stylesheet, put them right first: `css.replaceAll("./fonts/", "/assets/fonts/")`.
- Start the app with `hydrateRoot(root, <App />)` in place of `createRoot(root).render(<App />)`, best the way
  step 8 shows.
- `scripts` begins with the one that starts the app. After it come the files that it imports from the start, React
  ahead of what needs it: `["/assets/app.js", "/assets/react.js", "/assets/pergola.js"]`. The page runs those before
  the first one, each by itself. So leave out pages that load later, and whatever the first one does not import.
- Draw one page for each address, because the title and the marked link differ. Send any other address the
  plain page, and choose by `root.firstChild` which way to start.
- The security policy needs both hashes: `script-src 'self' <hashes.script>; style-src 'self'
  <hashes.style>`. For `style-src 'self'` alone, give `stylesheets: ["/assets/app.css"]` in place of `css`.
  The first paint then waits for one more request. The hashes change with the address of the first script, so take
  them anew for each page and build.
- With `script-src 'self'` alone the browser refuses the short scripts in the page. The theme, the widths and a folded
  sidebar are then wrong until the app starts, an early Enter sends the form, and a failed start says nothing. If your
  server cannot send hashes, put those scripts in files, as shown below.
- Until React has taken over a form, it sends nothing, so an early Enter does not load another page.
  What was typed or chosen by then in a field of the library reaches the app as the script starts. For an
  `<input>` of your own, read its value yourself when it is first drawn. A browser may have filled several fields
  by then, and all of them report in one go. So a form kept in one object needs
  `setForm((form) => ({ ...form, [name]: value }))`: with `setForm({ ...form, [name]: value })` only the last one stays.
- When the first script cannot be loaded, or it or a file it imports throws before the app has started, the page says
  so at its top, with a link that loads it again. `loadFailed` takes the words in the page's language,
  `{ text, reload }`, or false for a message of your own. Either way `<html>` then has the attribute `data-pg-failed`, so
  a style can put your message in the place of a form that does nothing. If a function of your own starts the app after waiting
  for something, end it with `.catch(reportError)`, or nobody hears that it failed.
- The page is drawn as the reader left the sidebar, folded or not. Give `sidebarKey` if the `AppShell` has a
  `collapsedKey` of its own.
- For a page that your own build makes, with its own tags for icons and scripts, put `parts.head` in its
  `<head>`, right after `<meta charset="utf-8">`, and `parts.body` first in its `<body>`. The hashes are the same. That
  page brings its own styles and script tags: first the files that the app's script imports, then that script.
- The page has no `style` attribute. A short script sets those styles before the first paint. React's
  development build compares the attribute's text and warns once, also of a folded sidebar. The production build does not.
- Everyone gets the same page. Never draw a person's name or data into it.

For a policy of `script-src 'self'` alone, this moves the short scripts into files. They stay where they are in the
page, without `defer`, because they have to run before the first paint:

```ts
const files: Record<string, string> = {};
const page = html.replace(/<script>([\s\S]*?)<\/script>/g, (_, text: string) => {
  const name = `/assets/start-${Bun.hash(text).toString(36)}.js`;
  files[name] = text;
  return `<script src="${name}"></script>`;
});
for (const [name, text] of Object.entries(files)) await Bun.write(`dist${name}`, text);
```

Send them like the other files with a hash in their name. The first paint waits for them.

## 6. The last data

`usePoll` takes data that is already there, with the time it was read. The page then shows it at once and
says how old it is.

```tsx
const SAVED = "overview";
const isOverview = (data: unknown): data is Overview =>
  typeof data === "object" && data !== null && "items" in data && Array.isArray(data.items);

function loadSaved(): { data: Overview; at: number } | undefined {
  try {
    const { data, at } = JSON.parse(localStorage.getItem(SAVED) ?? "{}");
    if (isOverview(data) && Number.isFinite(at)) return { data, at };
  } catch {
    // Cut off, from an older release, or storage is blocked. The page loads as on a first visit.
  }
  return undefined;
}

function save(data: Overview, at: number) {
  try {
    localStorage.setItem(SAVED, JSON.stringify({ data, at }));
  } catch {
    // Storage is full or blocked.
  }
}

function useOverview() {
  const [initial] = useState(loadSaved);
  const poll = usePoll({ key: "overview", read, every: 30_000, initial });
  const { data, updatedAt } = poll;
  useEffect(() => {
    if (data && updatedAt) save(data, updatedAt);
  }, [data, updatedAt]);
  return poll;
}
```

- **When it reads:** saved data counts as a read of its time. Data older than `every` is read anew at once,
  and newer data when `every` has passed since then. With `every: null` it is not read again by itself, so
  call `reload()` in an effect if it should be.
- **Check what you load.** `isOverview` has to refuse what the page cannot draw, because an older release may
  have saved something else.
- **It stays on the device.** Leave it out for anything private, and call `localStorage.removeItem(SAVED)`
  when the person signs out.
- **With `drawPage`,** start with `useState<ReturnType<typeof loadSaved>>()` and call
  `setInitial(loadSaved())` in an effect, because the drawn page did not have it. The first read has begun by
  then. The saved data shows until its answer comes, and never replaces it.

## 7. The last release as a dictionary

A browser that has the old script can take the new one as a difference to it
([RFC 9842](https://datatracker.ietf.org/doc/rfc9842/)). Chrome does. Others ignore the header and get the
whole file.

1. Send every script with `use-as-dictionary: match="/assets/app-*.js"` and
   `vary: accept-encoding, available-dictionary`.
2. At build time, compress each new file against the one it replaces:

   ```ts
   const patch = zstdCompressSync(next, { dictionary: last, params: { [constants.ZSTD_c_windowLog]: 20 } });
   const start = [0x5e, 0x2a, 0x4d, 0x18, 0x20, 0, 0, 0];
   const file = Buffer.concat([Buffer.from(start), createHash("sha256").update(last).digest(), patch]);
   ```

3. When a request accepts `dcz`, and its `available-dictionary` is `:<that hash in base64>:`, answer with the
   file and `content-encoding: dcz`.

## 8. A start in short turns

A page takes no input while a script runs. With a processor six times slower, an app with eight rows held it
up for 107 ms on a first visit and for 141 on a later one, five visits each. With what follows it was 28 and 4,
and the data came within 0.1 seconds of before. Over HTTP/1.1 the first paint came 0.1 seconds later, because one more script then
shares the line with the styles.

**Let React take over in slices.** Inside `startTransition` it stops every few milliseconds for whatever was
pressed. What somebody types meanwhile still reaches the app.

```tsx
const root = document.getElementById("root");
if (root?.firstChild) startTransition(() => void hydrateRoot(root, <App />));
else if (root) createRoot(root).render(<App />);
```

**Run React by itself.** With React in a file of its own (step 4), give it a tag ahead of the app's. The browser
then runs two short scripts, and takes input between them. `drawPage` writes the page so.

```html
<script type="module" crossorigin src="/assets/react.js"></script>
<script type="module" crossorigin src="/assets/app.js"></script>
```

Do not cut the start up with `import()`. The browser finds each of those files late, and the data came 1.3
seconds later on a first visit, or 0.6 with all of them preloaded.

**Leave the late parts to the library.** Two things are not needed as a page starts: the menu of its actions, and the
window that shows what could not be copied. Vite's production build makes files of them. The page fetches the menu when
it needs it, or once it has nothing else to do, and the window with the first copy that fails, or ahead on plain HTTP,
where a browser may well refuse to copy. So serve every file that the build writes. With Bun they are in the script from the start, because Bun cuts up or wraps much more for an `import()` than it
saves. A build condition says otherwise, as `conditions` in `Bun.build` or `resolve.conditions` in Vite, where the
standard ones have to stay in the list:

| Condition         | What it does                                                                           |
| ----------------- | -------------------------------------------------------------------------------------- |
| `pergola-whole`   | All from the start. For a Vite build into one script                                   |
| `pergola-late`    | Fetched later. For a Bun build with `splitting` and many pages, if it measures better  |
| `pergola-no-menu` | No menu at all, 5 kB less in one script. A page whose actions need one throws an error |
| `pergola-no-copy` | No copy button in `Breadcrumbs` and `CodeBlock`, 3 kB less. One that has it throws     |

The last two go together, and a page that throws does so on a server too. What the app imports itself, a `Menu` or a
`CopyButton`, is always there.

When the file of a menu is gone, because the app was updated while the page was open, the page says so and offers to
load itself again.

**Build the stylesheet with `target: "bun"`,** if Bun builds it. For `browser`, Bun rewrites `:is()`, `light-dark()` and
sides such as `inset-inline` for browsers that the library does not support. Without that its styles take 18.6 kB with
brotli instead of 19.7, and a phone reads a fifth less.

**No `:has()` in your styles, if a page draws charts.** With one such rule anywhere, Chromium checks it for every text that
comes or goes, also where it matches nothing. Libraries for charts write hundreds of texts to measure them. In a test page
with 600 of them, on a phone six times slower than a computer, 41 such rules took 14 seconds, one small rule 0.2 to 0.8,
and none 0.01. Set an attribute or a class instead.

**Get ready to write dates.** The first date takes about 35 ms, in one piece. A `Page` with `updatedAt` sees to
that while it waits for its data, and `drawPage` sooner, while the scripts are on their way. A page of your own
does it with this, whose hash the security policy needs:

```html
<script>window.requestIdleCallback?.(() => new Intl.DateTimeFormat().format())</script>
```

**Draw as many lines as will come.** A `Headline` keeps one line for its `detail` while it loads. On a phone four
facts take two, and everything below moves as they come. Give it a `detail` of the usual length that is there and
not seen, with `visibility: hidden` and `aria-hidden`. The layout shift went from 0.016 to 0.
