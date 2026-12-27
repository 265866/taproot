# Changelog

Notable changes to taproot. Releases are tagged `taproot-vX.Y.Z`. From v0.2.0 on, the `changelog` job of `.github/workflows/release-please.yml` writes each release's section in the release PR, from the Conventional Commit messages of taproot's own commits since the previous release. Notes that need more than a commit message wait under Unreleased until the release PR; see "Releases" in `CONTRIBUTING.md`.

## [0.16.0](https://github.com/265866/taproot/compare/taproot-v0.15.0...taproot-v0.16.0) (2026-12-27)

### Added

* **web:** draw the whole dashboard with Pergola ([#131](https://github.com/265866/taproot/pull/131)) ([c998e4a](https://github.com/265866/taproot/commit/c998e4a65ecd30cb02a8f16580c9734470c3a168))

### Fixed

* **web:** changes that reach the wrong account, device, or plugin, and other older dashboard faults ([#133](https://github.com/265866/taproot/pull/133)) ([0bb1f6c](https://github.com/265866/taproot/commit/0bb1f6cbe0d224e98027c6b9efe023ec57e22000))
* **web:** clearer messages when the connection drops during a save, and more room for a finger ([#134](https://github.com/265866/taproot/pull/134)) ([53618d7](https://github.com/265866/taproot/commit/53618d722c7bf2d28fa790e3165a5ea89ea2074c))
* **web:** one clear message when the server did not confirm a change, and notices that never cover a menu ([#135](https://github.com/265866/taproot/pull/135)) ([f63e416](https://github.com/265866/taproot/commit/f63e41633a1734d057ada344665b550e8f5de924))

## [0.15.0](https://github.com/265866/taproot/compare/taproot-v0.14.3...taproot-v0.15.0) (2026-12-23)

### Upgrading from 0.14

- The daily cap on the **Resets** page is gone. A reset still on its default setting, **Use when out**, is now used whenever every Claude account is out, however many were used that day. The 30-minute wait between uses and the minimum refill still apply. If you had set the cap to 0 so that taproot never used those resets, set **Automatic use** to **Off** before you upgrade.
- The expiry backstop no longer applies the minimum refill. In a reset's last hour, it uses any reset that still gives back at least 1% of a week, even one on **Hold**.
- `GET /taproot/api/v1/resets` no longer returns `settings.dailyCap`, and `PUT /taproot/api/v1/resets/settings` refuses it.

### Breaking changes

* **taproot:** use a needed reset without a daily cap, and any in its last hour ([5d922bf](https://github.com/265866/taproot/commit/5d922bfb5a8e0171f5a393276285192487e01e8c))

### Fixed

* **taproot:** use a needed reset without a daily cap, and any in its last hour ([5d922bf](https://github.com/265866/taproot/commit/5d922bfb5a8e0171f5a393276285192487e01e8c))

## [0.14.3](https://github.com/265866/taproot/compare/taproot-v0.14.2...taproot-v0.14.3) (2026-12-23)

### Fixed

* **web:** say whether Claude will likely need a reset before it expires ([16db45e](https://github.com/265866/taproot/commit/16db45ee71150ce2990cb716c2896dd596d41c03))

## [0.14.2](https://github.com/265866/taproot/compare/taproot-v0.14.1...taproot-v0.14.2) (2026-12-23)

### Fixed

* **web:** stack an account's resets of one kind on one card ([72d6dfc](https://github.com/265866/taproot/commit/72d6dfc1414d16296292bc2abc0d30163e70e353))

## [0.14.1](https://github.com/265866/taproot/compare/taproot-v0.14.0...taproot-v0.14.1) (2026-12-23)

### Fixed

* **taproot:** use a Fable reset without waiting for the weekly one ([32ec0ba](https://github.com/265866/taproot/commit/32ec0ba68dc5beb59837aee8468f089f771e7a53))
* **web:** show every reset on its own card with how many are left ([f135c02](https://github.com/265866/taproot/commit/f135c0265962c8c685b20dd05499e1650dbdb38b))
* **taproot:** read an account's resets again before using a second one ([b4f51ed](https://github.com/265866/taproot/commit/b4f51edadb4c008ed6cdeaa604ed58c94a41d0fe))

## [0.14.0](https://github.com/265866/taproot/compare/taproot-v0.13.0...taproot-v0.14.0) (2026-12-22)

### Added

* Claude Opus 5.6 and Claude Sonnet 5.6 are in the model list, also on servers started with `-local-model`, and requests to them get CLIProxyAPI's handling for the 5.6 models.

### Fixed

* **taproot:** accept soonest-reset-first in -check-config ([f5bcae0](https://github.com/265866/taproot/commit/f5bcae036f4d894ce7a68e90ea5f2f98af3c92e5))
* **taproot:** keep request-log bodies intact around streamed writes ([0971d62](https://github.com/265866/taproot/commit/0971d623ee0351763f4ef4448e1d779387dbfda1))

### Upstream

* Merges [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) up to [49290bdec](https://github.com/router-for-me/CLIProxyAPI/commit/49290bdec9e0eb8fb5b0f7c37300e1de2c404daa).

## [0.13.0](https://github.com/265866/taproot/compare/taproot-v0.12.1...taproot-v0.13.0) (2026-12-14)

### Added

* **codex:** enable remote compaction v2 in new Taproot setups ([7320034](https://github.com/265866/taproot/commit/7320034c260a0bb3bde827403db30dca56740fa2))

### Fixed

* **taproot:** keep Astra on pinned catalogs and guard Google Ultra login ([7c17fe8](https://github.com/265866/taproot/commit/7c17fe83184ad665a7bc4d1005ebb1f4542be8ac))

### Upstream

* Merges [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) up to [466d4c96b](https://github.com/router-for-me/CLIProxyAPI/commit/466d4c96b57575601b078317a09e5ee12a142f54).

## [0.12.1](https://github.com/265866/taproot/compare/taproot-v0.12.0...taproot-v0.12.1) (2026-12-11)

### Fixed

* **deps:** update Go, x/net, and Pion DTLS for security fixes ([01584db](https://github.com/265866/taproot/commit/01584dba01900772bb083904b05f344473b72cff))
* **auth:** record AI Studio stream failures after cancellation ([6cd7f16](https://github.com/265866/taproot/commit/6cd7f163df57d3e10ad17c33f4f8054fb67456fc))
* **claude:** lock setup-token reads during profile updates ([bf40308](https://github.com/265866/taproot/commit/bf40308458a05f7c7932fa63116359c044463e70))
* **antigravity:** bind response logging to each stream leg ([a433b36](https://github.com/265866/taproot/commit/a433b3656c4e4b182f36e49b36c4f749246fd4b1))
* **codex:** route GPT-6.3 Astra and accept Persistent mode ([dd7d1dc](https://github.com/265866/taproot/commit/dd7d1dc5de09e418913fb0a9b7217f17f28f1364))

## [0.12.0](https://github.com/265866/taproot/compare/taproot-v0.11.0...taproot-v0.12.0) (2026-12-08)

### Added

* **web:** open an account's Manage sheet from a link ([88f0f57](https://github.com/265866/taproot/commit/88f0f57d377ce9bd0d1882458d6449e146fceec5))
* **web:** redesign the Resets page around the resets you can use ([86f28f5](https://github.com/265866/taproot/commit/86f28f5cb84dfc874f8f2695a7efd3f5d9c834d4))

## [0.11.0](https://github.com/265866/taproot/compare/taproot-v0.10.1...taproot-v0.11.0) (2026-12-08)

### Upgrading from 0.10

- Dry run is gone from the **Resets** page: **Automatic use** is **Off** or **Live**, and it starts **Live**. A server still on 0.10's default, dry run, spends resets set to **Use when out** after this update, when every Claude account runs out, and the expiry backstop, on by default, spends any reset in its last hour if that still gives back at least a fifth of a week, even one on **Hold**. Full and weekly resets start on Use when out, and Fable resets on Hold. To keep taproot from spending any reset on its own, choose **Off** on the Resets page, or turn off the expiry backstop to keep only the backstop from acting. A server you had set to Off stays off.

### Breaking changes

* **taproot:** drop dry run; automatic reset use starts live ([58b47fc](https://github.com/265866/taproot/commit/58b47fc599986d285b0e40450934df46dd57d8c1))

### Added

* **taproot:** drop dry run; automatic reset use starts live ([58b47fc](https://github.com/265866/taproot/commit/58b47fc599986d285b0e40450934df46dd57d8c1))

## [0.10.1](https://github.com/265866/taproot/compare/taproot-v0.10.0...taproot-v0.10.1) (2026-12-08)

### Fixed

* **web:** keep the reset choice in view when a grant's label is long ([3753ad6](https://github.com/265866/taproot/commit/3753ad639425c302faf89624e39046a7a0fe6e1a))

## [0.10.0](https://github.com/265866/taproot/compare/taproot-v0.9.0...taproot-v0.10.0) (2026-12-08)

### Upgrading from 0.9

- A new **Resets** page spends Claude reset grants for you. Each reset is on **Hold** or **Use when out**: taproot uses it when every Claude account has run out and no account comes back within the hour, and an expiry backstop uses a reset in the hour before it expires if it still refills something. Full and weekly resets start on Use when out, Fable resets on Hold. Taproot reads every account's resets again before it spends one, and never spends one that would give back less than a fifth of a week. The feature starts in **dry run**: Discord says what taproot would have done, and nothing is spent until you choose **Live** on the Resets page.
- The Redeem buttons on **Accounts** now send the claim through the server (`POST /taproot/api/v1/resets/claim`), which keeps one journal of manual and automatic claims and refuses a second claim on an account while one is unsettled.

### Added

* **taproot:** spend Claude reset grants when every account is out ([5b4b292](https://github.com/265866/taproot/commit/5b4b29257b6494d7afe4d05836fa6ef9bb1f4f6d))
* **web:** add the Resets page and send manual redeems through the server ([cca1ac1](https://github.com/265866/taproot/commit/cca1ac1aa5c040b335b17bd4b0137c9b23037bf3))

## [0.9.0](https://github.com/265866/taproot/compare/taproot-v0.8.0...taproot-v0.9.0) (2026-12-08)

### Upgrading from 0.8

- This release merges upstream CLIProxyAPI up to [4b6f627dd](https://github.com/router-for-me/CLIProxyAPI/commit/4b6f627dd) (688 upstream commits, through v8.1.18). Most of it is Antigravity, Copilot, and Devin work, which taproot's dashboard does not show. For Claude, requests match Claude Code 2.1.334: the TLS handshake offers the post-quantum X25519MLKEM768 key exchange first, requests carry `x-claude-code-prompt-id` and related headers, and `anthropic-beta` gains the betas Claude Code sends, such as `tool-provenance-2026-10-26`. 429 replies from Anthropic now pass on its `anthropic-ratelimit-*` headers. For Codex, a "subscription sharing usage limit" error counts as the account's quota.
- At its first start, the server writes a generated `server.server-id` into `config.yaml`. Upstream's config writer saves the file with two-space indentation, so a file indented differently is re-indented; comments and values are kept. A read-only `config.yaml` gets a new ID at each start instead, and nothing else changes. The NixOS module keeps the ID across the `config.yaml` it writes at each start. 0.8.0 starts on the rewritten file, so going back to 0.8.0 needs no config change.
- The server now locks `config.yaml` (`flock`) while it reads or writes it, and writes it in place. A save no longer leaves a moment in which a reload reads an empty file.
- A Claude account whose refresh Anthropic refuses with "Refresh token expired" needs a new sign-in after the first refusal, not the second. It keeps serving until its access token expires, and the dashboard shows its refresh failing.
- New request logs end with a RESPONSE section in upstream's new layout, with `Headers:` and `Body:` labels. A local error, such as a dropped connection to the provider, appears there as an `Error:` line, and the request's detail on **Request Logs** lists it under **Local errors** in the Response section. Older records keep the layout they were stored with.
- New optional `config.yaml` settings from upstream, all off or unchanged by default: `server.shutdown-timeout` (seconds to let running requests finish on SIGTERM; websockets are not drained), `server.kv-store.sync-mode`, `server.kv-store.sync-interval`, `server.kv-store.ttl-refresh-threshold`, `routing.session-affinity-rebind-on-models`, payload `replace` rules, and `upstream.claude.cloak` defaults (`entrypoint`, `system-prompt-prefix`, `cache-ttl`). `config.example.yaml` documents each one.
- Upstream added `GET /v1/tunnel`, a websocket relay that accepts only keys from `access.api-keys`. Taproot leaves that list empty, so the tunnel refuses every connection. `/v1/decisions` and the Muse Code relay under `/muse-code/` need Proxy, like the rest of the proxy, and the new `/v8/management` routes need Admin.
- Upstream replaced Copilot's Auto model with Fusion tiers. Taproot's dashboard does not manage Copilot accounts.
- `github.com/gorilla/websocket` moves from v1.5.3 to the commit that fixes GO-2026-6278 (websocket mask keys drawn from a weak random source).
- `taproot-update` now also rolls back a release that crashes, or stops answering `/healthz`, in the minute after it first answers. Set `TAPROOT_HEALTH_SETTLE` in `taproot-update.env` to change the minute, or to 0 to turn the check off.

### Added

* **taproot:** roll back an update that fails after it first answers ([2d10ee2](https://github.com/265866/taproot/commit/2d10ee24279d46502a06a96f5b90572625f78bbb))

### Fixed

* **taproot:** match upstream's request log layout and split local errors ([ab09337](https://github.com/265866/taproot/commit/ab09337670c3977f170657c8c0c8757e525eeef2))
* **nix:** keep server.server-id across the config.yaml rewrite ([f211404](https://github.com/265866/taproot/commit/f21140400045b7d1c4c0c1d1536006a83d89e805))
* **taproot:** require the gorilla/websocket fix for GO-2026-6278 ([d0712f4](https://github.com/265866/taproot/commit/d0712f408a11c8831a894864fb34f20cf0df2a1b))
* **taproot:** show local request errors on the request log detail ([c8c4856](https://github.com/265866/taproot/commit/c8c485638953601f6f2a1a66e8a22982d1218e23))

### Upstream

* Merges [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) up to [4b6f627dd](https://github.com/router-for-me/CLIProxyAPI/commit/4b6f627dd4bd86c76248fd5f3e1fbbc01545bdc2).

## [0.8.0](https://github.com/265866/taproot/compare/taproot-v0.7.2...taproot-v0.8.0) (2026-11-21)

### Added

* **taproot:** alert on failing requests and backup problems ([91d8fb7](https://github.com/265866/taproot/commit/91d8fb7e6fc6fa33d0b811650560b70550ecdf78))

## [0.7.2](https://github.com/265866/taproot/compare/taproot-v0.7.1...taproot-v0.7.2) (2026-11-21)

### Fixed

* **taproot:** stop calling one exhausted account a degraded server ([515d383](https://github.com/265866/taproot/commit/515d383127888dea59a816d76eb95a4abd45741c))
* **taproot:** flag Claude logins whose refresh keeps failing ([bcf9423](https://github.com/265866/taproot/commit/bcf9423f6592c066d3565813b19d9477824de2f6))
* **taproot:** poll busy accounts hourly so dropped quota windows clear ([f726d3d](https://github.com/265866/taproot/commit/f726d3dc4985accf6e64ed93b492702c07df9816))

## [0.7.1](https://github.com/265866/taproot/compare/taproot-v0.7.0...taproot-v0.7.1) (2026-11-17)

### Fixed

* **taproot:** stop rounded Claude usage polls from reporting a limit ([#91](https://github.com/265866/taproot/pull/91)) ([f952f02](https://github.com/265866/taproot/commit/f952f023391190f05b6fd3e13d4705a20c3f045d))

## [0.7.0](https://github.com/265866/taproot/compare/taproot-v0.6.0...taproot-v0.7.0) (2026-11-12)

### Added

* **nix:** merge settingsFiles into config.yaml ([469f34e](https://github.com/265866/taproot/commit/469f34e40180567becf42df035bb57a2173a8390))
* **nix:** push release builds to a Cachix cache ([9fa0371](https://github.com/265866/taproot/commit/9fa0371eec3a2f5e80c2257525702048a6817c44))

### Performance

* **nix:** reuse the codec build across releases ([c6bebd2](https://github.com/265866/taproot/commit/c6bebd2eae4003a5f550ae7dd34eeec9c0615213))

## [0.6.0](https://github.com/265866/taproot/compare/taproot-v0.5.0...taproot-v0.6.0) (2026-11-12)

### Upgrading from 0.5

- Claude Fable 5.2 (`claude-fable-5-2`) comes from upstream CLIProxyAPI. Claude accounts list it in `/v1/models` and serve it.
- At its first start, the server adds price rows for `claude-fable-5-2*` and `claude-mythos-5-2*` (8 USD per million input tokens, 40 output, 0.20 cache read, 10 and 16 cache writes). Before, the Fable 5 row priced 5.2, so cost estimates for 5.2 traffic were too high, and the existing 5.2 history is repriced now. A row you already added with either pattern stays as it is.
- Cloaked Claude requests no longer get Anthropic's server-side refusal fallbacks added on their own, such as `claude-opus-5-5` falling back to `claude-opus-4-8`. Set `upstream.claude.server-side-fallback: true` in `config.yaml` to add them again. A request that names its own `fallbacks` keeps them either way.
- Claude accounts signed in with OAuth now open a new connection for each request instead of reusing idle ones. Upstream made this change because NATs and transparent proxies drop idle connections without notice. Under many concurrent requests, the time to first token can rise by the length of a TLS handshake.

### Added

* **taproot:** price Claude Fable 5.2 and Mythos 5.2 ([fa72c32](https://github.com/265866/taproot/commit/fa72c32f845a01015befc30f93cc8ea8cd726846))

### Fixed

* **taproot:** keep request-logs.keep-unrouted-404 working after the upstream sync ([b8529ac](https://github.com/265866/taproot/commit/b8529ac7917019a87777f879ac6fefe7a96a2468))

### Upstream

* Merges [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) up to [8bba7a77c](https://github.com/router-for-me/CLIProxyAPI/commit/8bba7a77c6bcbfd993516d26606bfecaa4ff49d0).

## [0.5.0](https://github.com/265866/taproot/compare/taproot-v0.4.0...taproot-v0.5.0) (2026-11-11)

### Upgrading from 0.4

- Check which version you run before you follow these notes. The 0.4.0 install examples, Quick start, quadlet, and compose file still pulled the `0.3` image tag, so a setup installed or updated from them runs 0.3. If your image tag, compose file, or quadlet says `0.3`, apply "Upgrading from 0.3" under 0.4.0 first, then these notes. Installs updated by `scripts/taproot/taproot-update` follow the tag they were set to. The examples now pull the current release line.
- The home page is a new Dashboard. It opens with a verdict (serving normally, degraded, or down), lists what needs you with one button each, and shows each provider's pool right now. Below that, a window of 1 hour to 30 days shows client requests, failures, latency, cost, recent failures, and the top devices and models. The old hero, tiles, provider rows, and "Where to go from here" cards are gone, and the model count moved to **System**. See [Dashboard](docs/dashboard.md).
- The database gains three tables: `client_requests`, `client_request_slots`, and `backup_scheduled_run`. They are created at start, and nothing else in the schema changes. `client_requests` records each client request once, however many accounts it tried. It starts empty, so the Dashboard counts only requests made after the upgrade. Usage keeps its full history, and a server with usage history shows the Dashboard rather than the first-run checklist. Client requests are kept as long as usage events.
- `/taproot/api/v1` has new admin-only endpoints: `GET /requests/summary`, `GET /requests/recent`, `GET /status`, `GET /attention`, and `GET /pools`. No existing endpoint changed.
- The sidebar shows badges on **Accounts**, **Access**, and **Backups**, and the tab title starts with a dot while something needs you. The Accounts badge used to count accounts. It now counts problems.
- On a touch screen, every button and link on the Dashboard and the sidebar is at least 44 pixels tall, and Usage's and Accounts' range buttons grow to match. On a phone, and on a phone held sideways, text is a step larger.
- Claude accounts show the Fable limit. Taproot now reads the limits list in Claude's usage response, so the Fable limit is recorded and charted with the 5-hour and weekly limits. A 5-hour reading from a session that has ended no longer shows as current. An account whose plan has no 5-hour limit (its limits list has no session entry) shows no 5-hour limit at all. Alerts call it the Fable limit.
- On **Accounts**, a Claude account's card and Manage sheet show the 5-hour, weekly, and Fable limits, with Fable's share of the weekly limit, and one button per kind of reset the account holds (full, Fable, 5-hour, weekly) in place of the single **Reset limits** button. Each asks first and shows what it will change. A Fable reset with no Fable use this week can't be spent.
- One **Show emails** switch in the sidebar replaces the per-page toggles on Accounts, Usage, Request Logs, Routing, and Config. Every page follows it, Access included. It is off on every page load and is never saved in the browser.
- On a phone, the Dashboard is a single column of cards: the verdict, a compact Needs you, Pools, then the window. Accounts and Usage put their options behind one **View** or **Options** button that opens a sheet, and on a desktop each page has one row of controls. Usage's Group by moved onto the cost chart.
- On a touch screen, a chart's reading on Accounts, Usage, and the Dashboard goes away 3 seconds after the finger lifts, and at once when the page scrolls or a touch lands elsewhere. Mouse and keyboard use are unchanged.
- The image and the release binaries are built with Go 1.26.11, for an HTTP/1 server crash in Go 1.26.10's `net/http` (GO-2026-6859). Building the request-log codec from source now ends with an `objcopy` step, because Go 1.26.11 refuses to link LLVM bitcode; CONTRIBUTING has the commands.
- A successful **Send test** of the Discord alerts, or a new webhook, clears the record of failed deliveries, so the "Discord alerts are not being delivered" item leaves **Needs you**.

### Added

* **taproot:** record client requests, with summary and recent endpoints ([#70](https://github.com/265866/taproot/pull/70)) ([e5ab222](https://github.com/265866/taproot/commit/e5ab222cdf1f549df13cc611397ce1eaeb9ad0e0))
* **taproot:** add status, attention, and pools endpoints ([#73](https://github.com/265866/taproot/pull/73)) ([c6f8393](https://github.com/265866/taproot/commit/c6f8393f7f799268e5b6cf07e09d6e8cb59894cf))
* **web:** denser console shell, status tokens, and shared primitives ([#72](https://github.com/265866/taproot/pull/72)) ([a6ac92d](https://github.com/265866/taproot/commit/a6ac92d7d5380f31ac477ee9a203ca796b5c6574))
* **web:** rebuild the Dashboard around a right-now verdict and Needs you ([#74](https://github.com/265866/taproot/pull/74)) ([8487a03](https://github.com/265866/taproot/commit/8487a03cca36389e7aec38b359e3b5a2c88ad295))
* **web:** one Show emails switch, readable sidebar, Pools links, and a Counting since caption ([#76](https://github.com/265866/taproot/pull/76)) ([13cf198](https://github.com/265866/taproot/commit/13cf198c67f89a41467baeb370397b5602bd29ef))
* record Claude's Fable limit and show Claude limits and reset kinds on Accounts ([#77](https://github.com/265866/taproot/pull/77)) ([cecb245](https://github.com/265866/taproot/commit/cecb245583ad5829cf89444e648b1fae558b4dd7))
* **web:** phone Dashboard Digest, and one-row controls with option sheets on Accounts and Usage ([#78](https://github.com/265866/taproot/pull/78)) ([d143c11](https://github.com/265866/taproot/commit/d143c11f1e6cae12e9c614e8586c44347e5c2f2b))

### Fixed

* **taproot:** keep the third-party notices independent of gopkg.in ([#81](https://github.com/265866/taproot/pull/81)) ([d0b49aa](https://github.com/265866/taproot/commit/d0b49aac97fbb4b3a04ccf793d93d6f3f9a546ff))
* show no 5-hour limit for Claude accounts that don't have one ([#80](https://github.com/265866/taproot/pull/80)) ([a82acd6](https://github.com/265866/taproot/commit/a82acd6d223a63e15bec08b6bf6376c385600a23))
* **web:** close chart readouts on touch screens ([#82](https://github.com/265866/taproot/pull/82)) ([1a07942](https://github.com/265866/taproot/commit/1a079429be94344f9eb05f34a7c6fa9aec2c7bbf))
* **taproot:** keep config reloads from reading config.yaml mid-save, and fix four flaky tests ([#84](https://github.com/265866/taproot/pull/84)) ([baaebc2](https://github.com/265866/taproot/commit/baaebc2418a93f8a70eeda84b47440a13f052690))

## [0.4.0](https://github.com/265866/taproot/compare/taproot-v0.3.0...taproot-v0.4.0) (2026-11-10)

### Upgrading from 0.3

- `PUT /taproot/api/v1/settings` refuses a field it does not know with 400 `invalid_body`, where it used to ignore it. It accepts only `access.version`, `access.devices`, `access.device`, `access.addresses`, `requestLogs.maxDays`, `requestLogs.maxBytes`, `requestLogs.excludePaths`, `requestLogs.keepUnrouted404`, `backups.dailyAt`, `backups.keep`, `ingest.pollInterval`, `alerts.discordWebhook`, and `alerts.enabled`. A script that sends back what `GET /settings` returns must first drop the read-only fields, such as `access.enabled`, `backups.nextRunAt`, and `info`, and a misspelled field, such as `daily-at` for `dailyAt`, now fails rather than changing nothing.
- `access.cache-ttl` is at most `10m`, and taproot no longer starts with a larger value. A device that took over another's tailnet address kept the other device's access for up to the whole TTL. Before you update, lower `access.cache-ttl` in `taproot.yaml` to `10m` or less, or remove it to use the default `1m`.
- `access.addresses` refuses an entry in Tailscale's ranges (`100.64.0.0/10` and `fd7a:115c:a1e0::/48`) or a wider range that includes one, such as `0.0.0.0/0`, and taproot no longer starts with one. Such an entry gave every tailnet device it covered Proxy and took Admin from admin devices. Before you update, replace it in `taproot.yaml` with the addresses outside Tailscale that need the proxy, and turn on Proxy for the tailnet devices that need it on the Access page. If you added `0.0.0.0/0` or `::/0` to open the proxy to every caller, set `access.enabled: false` instead, and remove the entry, because taproot refuses it even while access is disabled.
- NixOS: `services.taproot.settings.server.host` must now be a literal Tailscale address, an IPv4 address in 100.64.0.0/10 or a bracketed IPv6 address in fd7a:115c:a1e0::/48. A configuration that set it to a MagicDNS name, a LAN address, or another IPv4 address no longer evaluates. Remove that setting and set `services.taproot.tailscale.address` to the output of `tailscale ip -4` instead.
- `taproot.yaml` must hold one YAML document. Taproot used to read only the first document after a `---` line and ignore the rest; it now refuses to start with a second one. Merge them into one before you update.
- After a restore, taproot exits with status 75 so that its supervisor restarts it; a normal stop still exits 0. The shipped units and compose file restart on any exit. If your own unit or monitor treats a non-zero exit as a failure, allow 75.

### Fixed

* **taproot:** keep identifying callers after tailscaled restarts ([#46](https://github.com/265866/taproot/pull/46)) ([74efc7b](https://github.com/265866/taproot/commit/74efc7b963277bb4c96552630945d36231bdb33e))
* **web:** label nameless devices by their Tailscale IP ([#45](https://github.com/265866/taproot/pull/45)) ([529884c](https://github.com/265866/taproot/commit/529884c364f5f734538c2f933b2a252da044b7f4))
* **taproot:** admin devices read the model list and never raise access requests ([#47](https://github.com/265866/taproot/pull/47)) ([f3eb5c1](https://github.com/265866/taproot/commit/f3eb5c17dc420febb4025444b79902e12615024f))
* **taproot:** let the Admin switch work for devices from other tailnets ([#49](https://github.com/265866/taproot/pull/49)) ([b242aed](https://github.com/265866/taproot/commit/b242aed74d92b627ed2fc16b55554ecf8f35c93e))
* **taproot:** refuse Admin for the server's own node even before it is looked up ([#50](https://github.com/265866/taproot/pull/50)) ([58bb338](https://github.com/265866/taproot/commit/58bb33855316d484f2dd1d6bc2d4da8e3f8e073d))
* **taproot:** keep revoked access revoked across addresses, tabs, and websockets ([#51](https://github.com/265866/taproot/pull/51)) ([09e3d70](https://github.com/265866/taproot/commit/09e3d7030a8d7e04a7f0e255aa9e047e6e6d5730))
* **taproot:** make request log retention delete the oldest logs first ([#52](https://github.com/265866/taproot/pull/52)) ([f87ada2](https://github.com/265866/taproot/commit/f87ada2437818559a53c5d90eff68a5377905c2d))
* **taproot:** stop daily usage hangs and fix several usage and quota readings ([#53](https://github.com/265866/taproot/pull/53)) ([cc99e40](https://github.com/265866/taproot/commit/cc99e40c8b36dcf279d555a09928a670e48c02fd))
* **taproot:** bound request log memory and keep segments and keys safe ([#54](https://github.com/265866/taproot/pull/54)) ([dca4b47](https://github.com/265866/taproot/commit/dca4b477628ebe570d83f22eae485d593fef2bcd))
* **taproot:** harden the updater, release pipeline, nix module, and demo checks ([#55](https://github.com/265866/taproot/pull/55)) ([4d78a84](https://github.com/265866/taproot/commit/4d78a841c83eb13e365a8f1a7b19bb7a76431c70))
* **web:** make the dashboard shell honest, recoverable, and keyboard usable ([#57](https://github.com/265866/taproot/pull/57)) ([880a4e7](https://github.com/265866/taproot/commit/880a4e74877302b99b61745f34ab33f5b70873a9))
* **taproot:** make restores safe to run and harden backups and settings ([#58](https://github.com/265866/taproot/pull/58)) ([5e266d1](https://github.com/265866/taproot/commit/5e266d1f329c31d60a1e488a1c248a5457114024))
* **taproot:** keep queued records on shutdown and tidy first run and errors ([#56](https://github.com/265866/taproot/pull/56)) ([5da99f6](https://github.com/265866/taproot/commit/5da99f62f57ae2e9c62d3437b4d4cb33a59e6e43))
* **taproot:** fair setup claims, clearer denials, and safer tailscaled reads ([#59](https://github.com/265866/taproot/pull/59)) ([32e7d50](https://github.com/265866/taproot/commit/32e7d50b271d48de85d038802f79cd9bcd6758ef))
* **taproot:** reliable discord alerts, proxied quota reads, and fairer soonest-reset routing ([#60](https://github.com/265866/taproot/pull/60)) ([aad10ad](https://github.com/265866/taproot/commit/aad10adef1bb94253705a2baac2acb6d1c5c2ae3))
* **web:** make the dashboard home and system page honest and live ([#61](https://github.com/265866/taproot/pull/61)) ([fb6acfc](https://github.com/265866/taproot/commit/fb6acfcb1a334b1b0d0a756ddc88b0fe3d91fee2))
* **web:** fix alias data loss and broken account and sign-in flows ([#62](https://github.com/265866/taproot/pull/62)) ([932288f](https://github.com/265866/taproot/commit/932288f4607f808033e7c1ecd34455ac86f4225c))
* **web:** make quota views fast, honest about age, and safe to retry ([#63](https://github.com/265866/taproot/pull/63)) ([ed8ddd9](https://github.com/265866/taproot/commit/ed8ddd9f058fa20dac5133fc3278f6399eb208f9))
* **web:** keep usage analytics honest about stale data, ranges, and labels ([#64](https://github.com/265866/taproot/pull/64)) ([04fcfbe](https://github.com/265866/taproot/commit/04fcfbea69749c84d0b7d76b6aa3e05f9455eb4f))
* **taproot:** refuse a request-log max-days that overflows the age cutoff ([#65](https://github.com/265866/taproot/pull/65)) ([d5b1e9c](https://github.com/265866/taproot/commit/d5b1e9cbc77df95a02a48354b24ef1949453798b))
* **web:** make request and app logs reliable, faithful, and accessible ([#66](https://github.com/265866/taproot/pull/66)) ([5abe4dd](https://github.com/265866/taproot/commit/5abe4dd156a7eabd96c053cb317834d8f6cf9add))
* **web:** safer restores, accurate settings, and clearer access and setup screens ([#67](https://github.com/265866/taproot/pull/67)) ([70ea48c](https://github.com/265866/taproot/commit/70ea48c9453cb4d68ae8907815d09cd97ba3c0c5))
* **web:** keep concurrent config changes and fix config, routing, and plugin pages ([#68](https://github.com/265866/taproot/pull/68)) ([a2455d9](https://github.com/265866/taproot/commit/a2455d9d4c812ee87b56f7f5aac886ceb5159aaa))

## [0.3.0](https://github.com/265866/taproot/compare/taproot-v0.2.0...taproot-v0.3.0) (2026-11-09)

### Added

* **taproot:** refused devices become access requests you can approve ([#40](https://github.com/265866/taproot/pull/40)) ([dcc9179](https://github.com/265866/taproot/commit/dcc9179a095a54f5d235b252de2dc4f9d3975b61))

### Fixed

* **web:** hide the access stable ID header with its column on narrow screens ([#38](https://github.com/265866/taproot/pull/38)) ([bfb045a](https://github.com/265866/taproot/commit/bfb045adb82921b3c181f88d98bcdeb920a16276))
* **web:** dashboard pages work on phones ([#41](https://github.com/265866/taproot/pull/41)) ([cb07814](https://github.com/265866/taproot/commit/cb07814e41603f963f6e16a1a4a4cabc224addc0))
* **deps:** update Go, dashboard, and Nix dependencies before the release ([#42](https://github.com/265866/taproot/pull/42)) ([c846f89](https://github.com/265866/taproot/commit/c846f891a7a1cd45d743728323bafdfc76f05821))

## [0.2.0](https://github.com/265866/taproot/compare/taproot-v0.1.0...taproot-v0.2.0) (2026-11-09)

### Breaking changes

* **Access is per device.** Each tailnet device has a Proxy and an Admin switch, set on the new **Access** page or in `access.devices` by stable ID, and a new device has neither. `access.addresses` replaces `access.trusted-cidrs`. `access.allow-logins`, `access.admin-nodes`, and `access.trusted-cidrs` stop startup with a message naming their replacement; there is no migration. A device that leaves the tailnet is removed from `taproot.yaml` 24 hours later, and the server's own node keeps Proxy without an entry.

### Upgrading from 0.1.0

* Rewrite the `access` block of `taproot.yaml` before you start 0.2.0. List each device that keeps access under `access.devices` with `id` (its stable ID; `tailscale status --json` shows it as `ID`), `name`, and `proxy: true`, `admin: true`, or both; Admin does not imply Proxy. Move each `trusted-cidrs` string to `access.addresses` as an entry with `cidr:` (and an optional `note:`). See [the example](https://github.com/265866/taproot/blob/taproot-v0.2.0/examples/taproot/taproot.yaml). Or leave `access.devices` empty and claim the server from your device with the setup code it logs at start.
* Data written by v0.1.0 is not carried forward. Stop 0.1.0 first, so two servers never refresh the same OAuth tokens, then start 0.2.0 on a new data directory with your `config.yaml`, `taproot.yaml`, and `auths/` copied in. See [docs/stability.md](https://github.com/265866/taproot/blob/taproot-v0.2.0/docs/stability.md).
* Release images are published at `ghcr.io/265866/taproot`, signed and attested; the [README](https://github.com/265866/taproot/blob/taproot-v0.2.0/README.md) describes installing, verifying, and updating them.

### Added

* **taproot:** synthetic demo data and a screenshot capture script ([4f25922](https://github.com/265866/taproot/commit/4f25922cbf6e56137d399c31087b8930e45e8787))
* **taproot/reqlog:** lossless blob codecs for request-log payloads ([46cede6](https://github.com/265866/taproot/commit/46cede6b500a8fdde04bfdc768f2d2412c93b4fa))
* **taproot/reqlog:** compact request-log storage ([0316b76](https://github.com/265866/taproot/commit/0316b765021c47ca3d8c0a1e5151c4a40f3dba8d))
* **taproot/access:** give dashboard chunks the page's callers ([2023254](https://github.com/265866/taproot/commit/202325415f86d3e363575baaa41c6898d2dcee42))
* **taproot/reqlog:** serve a lean record detail with blobs on demand ([29a1baf](https://github.com/265866/taproot/commit/29a1bafc4c432d7cc653be7c6fae10db92a7f4a7))
* **web:** open request-log records lean and load payloads on demand ([376c91c](https://github.com/265866/taproot/commit/376c91cd2626d34df919f99def0150846d51c7ac))
* **taproot:** default backups to midnight and show both time zones ([#17](https://github.com/265866/taproot/pull/17)) ([00c1c86](https://github.com/265866/taproot/commit/00c1c869869a08a93ec8bc25d92043bb915e9d89))
* **web:** show request-log recording and keep-forever limits in settings ([#16](https://github.com/265866/taproot/pull/16)) ([af4c4e7](https://github.com/265866/taproot/commit/af4c4e7421b1e179e42c459d90c6de0146087c69))
* **taproot:** send discord alerts as components v2 cards ([#12](https://github.com/265866/taproot/pull/12)) ([a87199f](https://github.com/265866/taproot/commit/a87199f4aa19958b3072fc688773b9bf7daf7839))
* **taproot:** taproot version and help, and clear startup failures ([#21](https://github.com/265866/taproot/pull/21)) ([c135985](https://github.com/265866/taproot/commit/c135985331681d9902e9d3c039bf13c8f8e69972))
* **taproot:** grant access per device from a new access page ([#22](https://github.com/265866/taproot/pull/22)) ([620a401](https://github.com/265866/taproot/commit/620a401f98591bfa87bf3df8d65bbdc262826a06))
* **nix:** add a flake with packages and a nixos module ([#23](https://github.com/265866/taproot/pull/23)) ([af793e5](https://github.com/265866/taproot/commit/af793e5a8b1ca083cff83fec595b7104d8a51988))
* **taproot:** first start without config files, claimed with a setup code ([#25](https://github.com/265866/taproot/pull/25)) ([e568655](https://github.com/265866/taproot/commit/e5686553eaf9b1de886369473a32462579f4153d))
* **taproot:** opt-in updater that verifies signed releases and rolls back ([#31](https://github.com/265866/taproot/pull/31)) ([cc6cfed](https://github.com/265866/taproot/commit/cc6cfed67b3a073f084af3797ca329b3363fbf4c))

### Fixed

* **taproot/access:** admit the server's own node before allow-logins ([f150e91](https://github.com/265866/taproot/commit/f150e9109b93814b044acdc92bf0d2ea2a1adaf8))
* **taproot/reqlog:** keep escaped base64 runs, retry copy, and limit blob embedding ([2edbf64](https://github.com/265866/taproot/commit/2edbf64b6b16d3828679056d5d77cc8f122e7c7d))
* **web:** copy large bodies through the copy event on plain http ([4133e9b](https://github.com/265866/taproot/commit/4133e9bcb9ad8e770fea069966865a7b28f42a3a))
* **taproot:** ship accurate model prices and update them on upgrade ([#18](https://github.com/265866/taproot/pull/18)) ([02f4f54](https://github.com/265866/taproot/commit/02f4f54e9965af6bc4fcece7a86cb21509d45cc4))
* **taproot:** record upstream errors on streamed request logs ([131b9ae](https://github.com/265866/taproot/commit/131b9ae737321b03eb6194671ad46fefb7efc2d4))
* **ci:** start release builds on their tag so signatures name it ([#34](https://github.com/265866/taproot/pull/34)) ([8803bee](https://github.com/265866/taproot/commit/8803beeb047b4fd30bd47e2fbef4a72cf88ca0bc))
* **taproot:** back up the codex refresh journal and price the gpt-image-2 models ([#36](https://github.com/265866/taproot/pull/36)) ([10d9faf](https://github.com/265866/taproot/commit/10d9faf946bb7871261db9b467dbc25f19c96263))

### Performance

* **executor:** cut proxy overhead on large Claude requests ([a05f50b](https://github.com/265866/taproot/commit/a05f50b30faa6f77a7cf9c0b5820aef237a19261))
* **taproot/reqlog:** look up base64 bytes in a table ([6479898](https://github.com/265866/taproot/commit/64798989412153b58eb4a62fb4cca2b1bdd7fb35))
* **taproot/web:** serve the dashboard as cached, gzipped chunks ([46fa5e9](https://github.com/265866/taproot/commit/46fa5e98ffc3e9aeeced44c9d9de4ed4ae5356cd))
* **taproot/store:** keep 8 idle SQLite connections ([67f045e](https://github.com/265866/taproot/commit/67f045e582f823f66828ff59bf853f3da19cbabe))
* **taproot/ingest:** read current quota with a loose index scan ([ec1cfef](https://github.com/265866/taproot/commit/ec1cfef374944cdc4832d4a73c3e27a08c96025d))
* **taproot/ingest:** walk the devices TTL estimate in index order ([d3c9822](https://github.com/265866/taproot/commit/d3c98229374f91bbccf351c5951183c5f3252a1a))
* **taproot/ingest:** read device and session usage from hourly rollups ([741ab51](https://github.com/265866/taproot/commit/741ab51f09d6c52efca1aa5f5f107d6a42f985cc))
* **taproot/reqlog:** index the list filters and read stats ends directly ([d1c698f](https://github.com/265866/taproot/commit/d1c698f3447528e7d84158ddc403fdf793c819aa))

### Upstream

* Merges [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) up to [681ce41b6](https://github.com/router-for-me/CLIProxyAPI/commit/681ce41b6e44c45b15b79378b003909d6ba29e68).

## v0.1.0

The first release. Taproot is a fork of [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI), merged with upstream up to commit `6e6afab99`, that pools Claude and Codex subscription accounts behind one endpoint on a Tailscale tailnet.

### Added

- **Tailscale access guard.** Callers are admitted by the Tailscale login behind their source address, through the host's `tailscaled`. Only devices in `access.admin-nodes` reach the dashboard and the management API, and the guard adds the management key itself, so no key reaches a browser. It also refuses cross-site browser requests and DNS rebinding.
- **Quota ledger.** Five-hour and weekly utilization for every Claude and Codex account, from response headers and a poller for idle accounts, with pool projections and reset times.
- **Soonest-reset-first routing.** New sessions go to the account whose weekly window resets soonest; session affinity keeps running sessions on their account.
- **Usage and cost.** Requests, tokens including cache reads and writes, latency, time to first token, and failures, by account, model, session, and device, priced from an editable table.
- **Request logs.** Compressed per-session storage, a searchable SQLite index, and retention by age and size.
- **Backups.** Scheduled archives of the configuration, credentials, and database, with download and restore.
- **Discord alerts** for a hit limit, an empty pool, a broken login, and an expiring Claude reset grant.
- **Dashboard.** One Accounts page for quota, credentials, and sign-in, plus Usage, Request Logs, Backups, and Settings. Account emails are hidden until you choose to show them.
- **Deployment files.** `Containerfile.taproot` builds one image with the dashboard embedded. `examples/taproot/` holds a `config.yaml`, a `taproot.yaml`, and a rootless Podman quadlet.

### Changed from CLIProxyAPI

- The Go module path is `github.com/265866/taproot`. `scripts/taproot/sync-upstream.sh` rewrites upstream's path before each merge.
- `taproot.yaml` is decoded strictly, and taproot refuses to start without `access.allow-logins`.
- With `access.enabled: false`, only the proxy is open; the dashboard and APIs answer loopback only and still refuse browser requests from other sites.
- Taproot refuses to start in CLIProxyAPI's Home mode and with `--tui --standalone`, which would skip the guard.
- The dashboard has no login page, Quick Start, AI Providers, API-key editing, sponsor content, update check, or non-English locales.
- Upstream's release workflows, Dockerfile, and compose files are replaced by one CI workflow and `Containerfile.taproot`.
