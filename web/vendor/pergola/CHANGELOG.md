# Changelog

Versions follow [Semantic Versioning](https://semver.org). Before 1.0, a minor version may break things,
and says so here.

## 0.1.6 - 2026-12-27

### Changed

- **Toasts wait while something covers the page,** and no longer look for another place. Under a dialog of the library only a
  toast of tone `danger` shows. The rest comes once it closes, with the time that it had left, and so do all of them after
  the phone's menu. **What to do:** if the news belongs to the open dialog, say it in the dialog, as with `status`. As before, once
  there are more than `max`, three by default, the oldest quiet ones are dropped. Problems count too, and are never dropped.
- **The library no longer looks for dialogs that are not its own.** From 0.1.3 on it kept toasts off any
  `role="dialog"`, and for that it watched the whole page while a toast stood. That cost work with every text that changed,
  and it was still wrong for a dialog that was hidden, moved or faded in ways that nobody foresaw. **What to do:** call
  `useLayer(isOpen)` in each dialog that is your own, comes from another package, or is a `<dialog>`. Toasts then wait
  until it closes, and shortcuts rest as before. Without it a toast may cover the dialog, and under a modal `<dialog>` it
  cannot be pressed. If you call `useLayer` for something else already, toasts wait for that too.
- **A toast takes a press only once it has been in its place for 0.4 seconds,** and only for the button that the press began on. A
  key, a screen reader and a script press at once. **What to do:** nothing in an app. A browser test, or one with
  `userEvent`, that presses a toast waits that long first. `fireEvent.click` and `element.click()` need no wait.
- In a window less than 600px high, or 760px with a dialog open, one toast shows at a time, the newest.
- `drawPage` writes another script into the page. **What to do:** take the hashes that it returns, as LOADING.md says.
- The number on the phone's menu button counts the links under a link too, where that link has no count of its own.
- With Vite, what toasts need is in the first file, and no longer in one of its own.

### Fixed

- **A press on a toast runs what the finger went down on, or nothing.** When the toast left or was replaced meanwhile, the
  action of the next one ran, or the page under it got the press. From the first touch until the click nothing in the
  list changes now, nor does it move with the page's banner, for 3 seconds at most. Where one was, an
  empty box takes every press for 0.4 seconds, for the second tap of two.
- No toast leaves unseen: time stands still while the list is taller than its room.
- **A menu whose file is still on its way takes nothing from a reader who has gone on.** It opened later all the same, took
  the focus from another field, and Enter there ran an action. Any key, a press elsewhere and focus that moves on now end
  the wait. The button says that it is expanded only once the menu is there.
- **"Could not load" stays in view** beside a CopyButton with `quiet`. It faded with the button and could still be pressed,
  which loaded the page again.
- A copy that waits for its text writes nothing once its button is gone, offers another value or was reset. No text is kept
  in memory once the browser has done or refused what it was asked, nor by the window to copy by hand after it closes.
  That window does not open for a button that is disabled by then.
- A press on Refresh that waits for a read is dropped when the page gets another `title` or another `onRefresh` meanwhile. It
  read another item or account twice. A failure is no longer said on the next page. **What to do:** give the same function
  each time, as `reload` of `usePoll` is, or such a press is lost.
- With two shells on a page, one that changes or goes no longer takes back what the other says on `<html>`. When an app
  fails as it takes over a page from `drawPage`, what that page said there goes too.
- The phone's menu closes when `phoneBelow` or `layout` changes. The page behind it stayed out of reach.
- F6 goes back from a toast to where the reader was, also after a dialog was open in between.
- The name beside a folded sidebar's icon goes with Escape, and when the sidebar unfolds.
- LOADING.md: the example for files that outlast a release put the parts that come later into the first file.

## 0.1.5 - 2026-12-27

An app has nothing to change.

### Added

- The build condition `pergola-no-copy`, for an app whose pages have no path or block of code to copy. `Breadcrumbs` and
  `CodeBlock` then leave the copy button out, with the window to copy by hand. LOADING.md has it beside `pergola-no-menu`,
  and both work together.

### Fixed

- A switch, a select or a button in a box of the app's own stands in the middle of its table cell again. Since 0.1.4 it
  stood 3px too high.
- A text field and a combobox with an error show their focus as clearly as one without, as before 0.1.4. The same goes
  for a search field under the pointer.
- Under a finger, the app's name in the sidebar, the button that folds it, the links of the folded sidebar, a full-size
  Switch whose label is hidden, a table's row that is one link and a search field answer to 44px. In the folded sidebar
  the app's icon and the button beside it have 40px each, which is all there is. For that, a Switch with a hidden label
  stands 2px further in on a touch screen. With a mouse nothing moves.
- Tab to a control of the page's strip no longer scrolls the page up.
- A wheel that counts in lines or pages moves a line of tabs or segments as far as any other. It moved by 3px.
- Control+B leaves the sidebar alone while a dialog or a menu is open.
- Meter and Progress give a screen reader 28 and not 28.000000000000004.

## 0.1.4 - 2026-12-27

### Changed

- With Bun, all of the library is in the script from the start again, as in 0.1.2. In 0.1.3 its `import()` made Bun wrap
  most of a build in one script, and cut one with `splitting` into many files, fifteen where there were six. **What to do:**
  nothing. If you turned `splitting` off for 0.1.3, turn it on again. A build may choose, with the conditions that
  LOADING.md lists: `pergola-whole`, `pergola-late`, and `pergola-no-menu` for an app without menus in its pages, whose one
  script is 5 kB smaller with it. **For a Vite build into one script,** add `pergola-whole`.
- With Vite, the parts that come later are fetched as soon as the page has nothing else to do. So a page that stays open
  while the app is updated has its menu. The window to copy by hand is fetched ahead only on plain HTTP, where a browser
  may well refuse to copy. Elsewhere it comes with the first copy that fails.
- There is a new label, `reload`. **What to do:** nothing with `labels` on the provider. An app that keeps a whole
  `PergolaLabels` of its own adds it, or TypeScript refuses that.
- `drawPage` writes another script into the page. **What to do:** take the hashes that it returns, as LOADING.md says.
- A few boxes are elsewhere, for an app with styles or tests of its own that reach into the library: the phone's status is
  beside `pg-strip-end` and no longer in it, and what a `ThemeSwitch` shows of a choice is in a `pg-theme-switch-face`.
- The library reads its own `package.json` to find some of its files. **What to do:** if you keep a copy of the library in
  your app, copy that file too.
- A search field, a text field and a combobox show their focus ring also while a button inside of them has the focus.
- In a `FilterBar` on a phone, a `SegmentedControl` has the whole line only if it is right inside of the bar.

### Fixed

- **Pages with charts on a phone.** The library's styles had 41 rules with `:has()`, some of them for the whole page. They
  made Chromium look at the page again with every text that came or went, and a library for charts writes hundreds of
  texts to measure them. There are none left. In a test page with a chart and a table, the start took 0.37 seconds of
  work instead of 2.9. **What to do:** nothing, but if your own styles have `:has()`, LOADING.md says what it costs.
- When the file of a menu, or of the window to copy by hand, is gone after an update of the app, the page says so and
  offers to load itself again. A press did nothing.
- The strip on a phone cuts a status only when there is no room, and no longer at 40% of the width. The page's name and
  the status each get what they need, and half of the room when both are too long.
- A button that reads as text answers to 44px under a finger, in text, in tables and by itself.
- A locked switch that is on no longer looks like one that is off, in the light theme.
- NeedsYouList empties its last announcement when the app begins to write it in another way, such as with an address
  hidden. A screen reader could read an old result again.
- An age such as "3 min ago" no longer brings the code for numbers in every language along.

## 0.1.3 - 2026-12-26

### Added

- `AppShell`: `attention`, the number on the phone's menu button, for an app that counts better than its links do.
- `FormField`: `keepHint` leaves the hint above an error, and both describe the control.
- `drawPage`: when a page's script fails, `<html>` has the attribute `data-pg-failed`, also with `loadFailed: false`. A
  style can then put a message of your own in the place of a form that does nothing.
- IconButton: with `aria-busy` in the place of `busy`, `spin` turns the icon and the button still takes a press.

### Changed

- A page starts with about 4 to 5 kB less script after compression, or 5%, when its actions need no menu. That menu is
  fetched once a page has one. Its button is there from the start, and pressed too early it opens a moment later. What
  keeps toasts off a dialog, and the window of a CopyButton that may not copy, come later too. **What to do:** serve
  every script that the build writes, not only the first. A test that presses "More actions" waits for the menu, as with
  `findByRole`. A Bun build with `splitting: true` and no `import()` of its own is better without that option, as
  LOADING.md says. In one script, everything is still there from the start, and it is 0.1 to 3 kB larger than before.
- The phone's menu button adds up all counts and alerts of its links, and red or yellow dots, in the worst of their
  tones. Until now it counted red ones only. Its name reads what the badges say, such as "Open menu, 4 running, 3 new",
  or "3 need attention" when all of them do. **What to do:** give `attention` for another number, and 0 for none.
- A press on Refresh while a read runs is kept, and `onRefresh` is called once more after it. It was dropped. The button
  has `aria-busy` then, and no longer `aria-disabled`.
- The sort menu above a table's cards is always the browser's own picker, and no longer only on a touch screen.
- `drawPage` writes another script into the page. Take the hashes that it returns, as LOADING.md says.

### Fixed

- NeedsYouList hides what it announced as soon as the app's `formatText` hides it. The sentence was kept as it was first
  read out, with an address in it.
- When a copy that was overtaken ends after the newer one, the newer text is written once more. No browser promises the
  order. Firefox and Safari allow it within about five seconds of a press. If it is refused, "Copied" goes.
- IconButton and CopyButton keep their width in a narrow line, and with it what a finger hits.
- On a phone, toasts no longer cover an open dialog that the app draws itself, nor push the buttons of the library's own
  out of a low window. They take the room above or under it, or wait until it closes, and their time waits with them.
- A second tap on a toast's Dismiss, or a tap on a toast that has just gone, no longer presses what is under it.
- At 320px the page's name fits between the way back and a status in the strip. A long status takes at most 40% of the
  width. A button with words that is alone on a row's line no longer touches the row's edge. The first link of
  breadcrumbs starts at the edge under a finger too.
- README: with Tailwind 4 and Bun, all mixed colors of the library turned solid. It now says how to avoid that.

## 0.1.2 - 2026-12-26

### Added

- DataTable: `cardColumns="fit"` puts cards beside each other where they have 300px each.
- DataTable columns: `before`, an icon in front, and `under`, a quieter second line. Both are outside the row's link.
- `static.css`: `pg-prose` for running text, lists, code and plain tables without a class on each, with `data-page` and
  `pg-prose-wide`. The file grows by 4 KB, or 0.7 KB with brotli.
- `drawPage`: a page whose first script cannot be loaded, or throws before the app has started, says so, with a link
  that loads it again. `loadFailed` changes the words or turns it off.
- `drawPage`: a sidebar that the reader folded is folded from the first paint. `sidebarKey` is for an `AppShell` with
  a `collapsedKey`.
- `drawPage` also returns `parts`, for a page that the app's own build makes.
- SettingRow: `controlWidth`, for a field that holds more or less than 220px does.
- The item of `phoneItems` that opens the menu takes a `shortLabel` for the bar. Its `label` is then the accessible name.
- `useClipboard(offered)` takes what is offered to be copied now, and forgets the result for another text.

### Changed

- PageHeader on a phone: when every action is in the menu, its button stands beside the title, not on a line of its own.
- `drawPage` writes other scripts into the page than before. Take the hashes that it returns, as LOADING.md says.
- A page costs less to start and to draw again. Links of `AppShell` that say the same as before, and the
  placeholder rows of a table, are no longer drawn with each change of the app's data. So give `AppShell` a
  new object for a link that changed, and never change one in place.
- `UpdatedAgo`, and so a `Page` with `updatedAt`, gets ready to write dates while the first data is on its
  way. The first date took longer than all else a page draws with its data. Not in Safari.
- On a phone, the browser lays out what is in the menu when it is first opened, and no longer with the page.
- `drawPage()` runs each of the other `scripts` by itself, in the order given and before the first, so the
  browser takes input between them. The one that starts the app stays the first in the list, as in
  `["/app.js", "/react.js", "/pergola.js"]`. Leave out what it does not import from the start, such as a page that
  loads later, because it would run now.
- `drawPage()` holds a form until React has taken it over, and no longer only until the scripts have loaded. A form that
  React does not draw, such as one inside `dangerouslySetInnerHTML`, stays held.
- On a touch screen, small buttons take more room. Each keeps the 44px that a finger needs free around it, with a margin of
  6 or 8px on every side of an IconButton or CopyButton, so two of them stand 12 to 16px further apart. Links and
  toggles in a Badge, "Show more" under a LineClamp, and the parts of a Headline that filter keep it above and under
  them. Rows, cards, fields and the bars of the library use their own padding for it, so most stay as they were. With a
  mouse nothing changes. Check places where several icon buttons fill a narrow line.
- An `onClick` or another handler on an IconButton with `href` is typed for the element that is drawn, an anchor or a
  button. One that uses what only a button has no longer compiles there, and would have thrown. Ask first, with
  `event.currentTarget instanceof HTMLButtonElement`. A handler that says itself that it is for a button still compiles.
- A drawn page with an `UpdatedAgo` gets ready to write dates while its scripts are on their way.

### Fixed

- On a touch screen, a tap on the edge of a small button could press the one beside it, because both reached out over
  the gap. No two targets share any room now, and what is drawn is always its own.
- FormField includes the word "optional" in the description of its control.
- Combobox, Select and Menu answer PageUp and PageDown, by eight items. In a Combobox without a search field, a space
  chooses.
- A NumberField in a `FormField` or `SettingRow` that shows an `error` sends its number again when it is left. While
  the row is `saving`, neither leaving nor Enter sends the same number twice. Escape ends the try.
- An early edit of a NumberField that was left before the script came is reported once, not twice.
- IconButton keeps an app's `title`, and with `href` also its `id`, `data-*`, `aria-*` and handlers.
- Tabs and a SegmentedControl on one line keep the chosen one in view when counts come later, until the reader scrolls.
- A SegmentedControl of links with `overflow="scroll"` no longer draws them over each other, and one at the end of a
  section's line breaks no word on a phone.
- The sort menu above a table's cards cuts no name on a narrow phone.
- Escape with Shift, Control, Alt or Command does not close a dialog, a menu or a list. It is left to the app.
- The newest copy wins on the whole page. An older one that still waits for its text writes nothing, says nothing, and
  calls neither `onCopied` nor `onFailed`; `copy()` and `copyText()` then resolve to false. "Copied" goes from the
  button before as another one is pressed.
- CopyButton says "Copied" only of the value and the press that it was for. When `value` changes, or the button goes,
  it is as if it was never pressed. A function as `value` is called once for a press. One function looks like the next
  to it, so give the button a `key` for what the function copies.
- After a refusal, SignInScreen moves the focus and selects text only if the reader has not typed since, nor left the
  place, not even for a moment.
- A callout or an error in plain English no longer downloads the font for accented letters.
- A long version stays inside the sidebar, and LoadMore has room around it in the frame of a section.
- SettingRow and FormField write a `<label>` only around a control that can have one. The words of a fact, or of a
  group of buttons, are a `<span>` with the same class.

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
