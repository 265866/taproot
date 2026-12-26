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
            { name: "pergola", test: /node_modules\/pergola\//, priority: 1 },
          ],
        },
      },
    },
  },
};
```

It costs 1.2 KB on the first visit. Load pages that few people open with `React.lazy`.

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
- Start the app with `hydrateRoot(root, <App />)` in place of `createRoot(root).render(<App />)`.
- Draw one page for each address, because the title and the marked link differ. Send any other address the
  plain page, and choose by `root.firstChild` which way to start.
- The security policy needs both hashes: `script-src 'self' <hashes.script>; style-src 'self'
  <hashes.style>`. For `style-src 'self'` alone, give `stylesheets: ["/assets/app.css"]` in place of `css`.
  The first paint then waits for one more request.
- Until the script has come, a form in the page sends nothing, so an early Enter does not load another page.
  What was typed or chosen by then in a field of the library reaches the app as the script starts. For an
  `<input>` of your own, read its value yourself when it is first drawn.
- The page has no `style` attribute. A short script sets those styles before the first paint. React's
  development build compares the attribute's text and warns once. The production build does not.
- Everyone gets the same page. Never draw a person's name or data into it.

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
