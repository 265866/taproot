# Contributing to taproot

Taproot is a hard fork of [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI). It keeps merging upstream's proxy and provider code, and adds its own access guard, quota and usage tracking, request logs, backups, alerts, and dashboard. This page explains what belongs in taproot, how the fork stays mergeable, and what to check before you send a change.

To report a vulnerability, follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## What belongs here

Taproot changes are welcome in these places:

- `internal/taproot/**`: the fork's Go modules (access, ingest, request logs, backups, alerts, settings, routing, and the embedded dashboard).
- `web/**`: the dashboard. It is a hard fork of the CLIProxyAPI Management Center and no longer follows it.
- `scripts/taproot/**`, `Containerfile.taproot`, `examples/taproot/**`, and the taproot documentation.
- `flake.nix`, `flake.lock`, and `nix/`: the Nix packages, the NixOS module `services.taproot`, and its VM test.

These belong upstream, in CLIProxyAPI, rather than here:

- Provider protocols, translators (`internal/translator/`), executors, and other proxy behavior that is not specific to taproot. A change there conflicts with every upstream merge.
- Home mode (CLIProxyAPIHome). Taproot refuses to start in it.

The dashboard removed some upstream features on purpose: Quick Start, AI Providers and API-key provider editing, sponsor content, the login page and management key, and the non-English locales. Do not bring them back. [`web/README.md`](web/README.md) has the full list.

[`internal/taproot/DESIGN.md`](internal/taproot/DESIGN.md) describes how taproot is built and why: the upstream boundary, the security model, each module's design and the measurements behind it, the `/taproot/api/v1` contract, and the dashboard's scope. Read it before structural work, and update it in the same change. [`web/README.md`](web/README.md) describes the dashboard's structure and conventions.

## The upstream boundary

Taproot stays cheap to merge with upstream. The "Upstream boundary" section of `DESIGN.md` is the source of truth. In short:

- Taproot's module path is `github.com/265866/taproot`. The sync script rewrites upstream's path (`github.com/router-for-me/CLIProxyAPI/v8`) in each upstream snapshot before merging it, with `scripts/taproot/rewrite-module-path.sh`, so import lines do not conflict. Do not rewrite imports by hand.
- Fork code lives in `internal/taproot/**` and plugs into the server through server options.
- `DESIGN.md` lists each upstream file taproot edits, with the reason and the size of the edit. A new upstream edit needs the same: keep it as small as you can, and add its reason to `DESIGN.md` in the same change. `scripts/taproot/check-upstream-boundary.sh` fails on a changed upstream file that the section does not name in backticks.
- Upstream files that taproot deleted stay deleted. `scripts/taproot/sync-upstream.sh` keeps them deleted when upstream changes them. It stops on every other conflict, and on new upstream files of the kinds taproot deletes, such as a new `docs/*.md` guide, so a person decides whether to keep each one.
- The rewrite must give the same output for the same upstream commit. `scripts/taproot/check-rewrite.sh` checks that it still reproduces the last snapshot; the sync script runs that check first.
- Backend code for providers the dashboard dropped stays in the Go tree, because deleting it would conflict with upstream merges.

To merge upstream, add the remote and run the sync script. It never pushes.

```sh
git remote add upstream https://github.com/router-for-me/CLIProxyAPI.git
scripts/taproot/sync-upstream.sh --dry-run
scripts/taproot/sync-upstream.sh
```

Merge a sync's pull request with a merge commit, never a squash or a rebase. The next sync looks for the rewritten snapshot commit in `main`'s history and uses it as the merge base.

## Rules for changing code

These rules keep upstream merges cheap and protect behavior that users and long-running streams depend on. They apply to people and coding agents alike.

- Do not change `internal/translator/`. It is upstream code, and every edit there conflicts with upstream merges; a translator fix belongs upstream.
- In every executor, the user's payload configuration is the last change to a request's content. That holds on streaming, WebSocket, continuation, retry and fallback, image, and token-count paths. Finish all built-in translation, normalization, injection, and cleanup first, then apply the payload rules exactly once to the final payload. Nothing after them may overwrite a configured value or restore a filtered field; only transport framing, serialization, signature calculation, and read-only validation may follow. A change to a request-building path needs a regression test for this order.
- Set timeouts only while acquiring credentials. Once an upstream connection is established, nothing on it gets a timeout. The intended exceptions include the Codex websocket liveness deadlines in `internal/runtime/executor/codex_websockets_executor.go`, the wsrelay session deadlines in `internal/wsrelay/session.go`, the management APICall timeout in `internal/api/handlers/management/api_tools.go`, the `cmd/fetch_antigravity_models` utility, the per-attempt timeout of remote model catalog fetches in `internal/registry/catalog_sources.go`, and taproot's own outbound calls, which are not proxied traffic: the idle-account usage poller (30 s), the alerts reset-grant read (30 s), the resets module's grant and profile reads (30 s) and claim (25 s), the Discord webhook POST (15 s) and its test send (10 s), and the tailscaled LocalAPI calls (3 s).
- Keep the promises in [`docs/stability.md`](docs/stability.md). A database change only adds tables, indexes, or nullable or defaulted columns. A renamed or removed `taproot.yaml` key needs a line in the release notes that says what to change.
- Taproot refuses to start in CLIProxyAPIHome mode (`-home-jwt`), so Home features are out of scope.
- Endpoints under `/v0/management` are deprecated. Change them only when a compile error requires it.
- `internal/runtime/executor/` holds executors and their tests only. Helpers go in `internal/runtime/executor/helps/`.
- In upstream code, JSON, Base64, and regular expressions go through `github.com/MoeForge/moego/json`, `github.com/MoeForge/moego/ojson`, `github.com/MoeForge/moego/base64`, and `github.com/MoeForge/moego/regexp`, never `github.com/tidwall/gjson`, `github.com/tidwall/sjson`, or the standard `encoding/json`, `encoding/base64`, or `regexp`. Make every JSON write (`Set`, `SetRaw`, `Delete`, and the like) on an `*ojson.Doc`, pass the document from stage to stage, and serialize it once at the end, rather than editing raw `[]byte` or `string` payloads. This is upstream's rule, and an edit to an upstream file follows it. Taproot's own modules under `internal/taproot/` are exempt and may use the standard library.
- Go code follows upstream's style: `gofmt` with goimports ordering, errors wrapped with context, a shadowed error named after its call (`errStart := server.Start()`), a close error in a `defer` logged rather than dropped, logrus for logging with no secrets or tokens in a log line, no `log.Fatal` or `log.Fatalf`, and no panic in an HTTP handler, which logs the error and returns a meaningful status instead.
- Tests of TTLs, expiry, ordering, or cache eviction use a controllable clock (a `nowFunc` or fake clock) or explicit timestamps, not wall-clock `time.Sleep`. Timer granularity (about 15.6 ms on Windows) and CI load make sleeps flaky.
- Comments and new Markdown are in English.

## Before you send a change

Run the checks that CI runs:

```sh
GOTOOLCHAIN="$(bash -c 'source scripts/taproot/upstream-lib.sh && go_toolchain')"
export GOTOOLCHAIN
go build ./...
GOOS=linux go vet ./...
git ls-files -z '*.go' | xargs -0 "$(go env GOROOT)/bin/gofmt" -l
scripts/taproot/check-upstream-boundary.sh
go test -skip '^TestAdvertiserAndBrowser_Integration$' ./...
golangci-lint run
go run golang.org/x/vuln/cmd/govulncheck@v1.9.0 ./...
cd web && bun install --frozen-lockfile && bun run verify && cd ..
docker build -f Containerfile.taproot .
```

`go vet` runs for linux, as in CI: on Windows it also checks upstream's `internal/pluginhost/loader_windows*.go` and flags its `unsafe.Pointer` use. CI uses the Go version in `go.mod` (its `toolchain` line, else its `go` line), and `Containerfile.taproot`'s `GO_VERSION` must match it. `gofmt -l` must print nothing. Run the `gofmt` of `go.mod`'s Go version, as that line does, and not the installed Go's. `gofmt`'s output changes between Go releases, so a newer `gofmt` flags upstream files, and rewriting them makes upstream merges conflict. `scripts/taproot/sync-upstream.sh --checks-only` runs that `gofmt` check along with the build, vet, test, and dashboard checks. The skipped test is upstream's and needs real mDNS multicast. `.golangci.yml` reports only taproot-owned code (`internal/taproot/`, `scripts/taproot/`, and `taproot_*.go` files); CI runs golangci-lint v2.15.0. Format the Go files you change with that `gofmt` (or `gofumpt`). Add or update tests for any change in behavior. For a dashboard change, also load the page in a browser against a running server.

A plain `go build` links a stub request-log codec. A server built that way cannot read the Lepton (JPEG) and PNG blobs that the image's compactor writes. The image builds the Rust codec library and links it with the `taproot_codecs` build tag; to build the same way on Linux, with cgo and a Rust toolchain:

```sh
(cd internal/taproot/reqlog/codec/native && cargo build --release && \
  objcopy --remove-section=.llvmbc --remove-section=.llvmcmd target/release/libtaproot_codec.a)
go build -tags taproot_codecs -o taproot ./cmd/server
```

The Nix build reads two files that the lockfiles decide: `nix/vendor-hash` (from `go.sum`) and `web/bun.nix` (from `web/bun.lock`). After a change to either lockfile, run `scripts/taproot/nix-refresh.sh` on a machine with Nix and commit what it changes; CI's `nix-hashes` job fails until you do. `nix flake check` builds the packages and runs the NixOS VM test, as CI's `nix` job does; the VM test needs KVM.

Keep personal data out of the repository. Tests, fixtures, screenshots, and examples use example values such as `alice@github`, `example.com`, `100.64.0.x`, and `tailnet-0000.ts.net`, never a real login, email, node ID, address, or token.

Use [Conventional Commits](https://www.conventionalcommits.org/), such as `fix(taproot): …` or `feat(web): …`. After a dependency change in `go.mod`, `web/package.json`, `web/bun.lock`, the codec's `Cargo.lock`, or `RUST_VERSION` in `Containerfile.taproot`, run `bun scripts/taproot/third-party-notices.ts` to update [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). It needs Go, Bun, and a Rust toolchain, and CI fails when the file is stale.

By contributing, you agree that your contribution is released under the [MIT License](LICENSE).

## Dependency updates

[Renovate](https://docs.renovatebot.com/) opens update pull requests once a week, as `renovate.json` configures it. The "Dependency updates" section of `DESIGN.md` has the details.

- **What it updates.** The dashboard's packages and Bun, the codec's crates, the GitHub Actions, the `Containerfile.taproot` base images and their digests, the Rust toolchain in the image and in CI, the flake inputs, and three Go modules: `modernc.org/sqlite`, `github.com/klauspost/compress`, and `github.com/andybalholm/brotli`.
- **Why not the other Go modules.** Other module updates normally arrive with upstream syncs. Taproot raises a version earlier when an advisory blocks CI. Renovate updates only the golang image digest. `GO_VERSION` follows the `toolchain` line when present, otherwise the `go` line. The SQLite driver's indirect dependencies move only with the driver, because it needs the exact `modernc.org/libc` version that its own `go.mod` names. The "Upstream boundary" section of `DESIGN.md` records each `go.mod` line taproot changes, with its version, so a Go update pull request must update those entries before it merges, including any upstream requirement that minimal version selection newly raises. Renovate repeats this in the pull request's description.
- **What merges itself.** Digest pins and digest updates of the `Containerfile.taproot` base images merge once CI passes. Every other update waits for a review, including a GitHub Action's digest update: it means the action's version tag now names another commit, and CI does not run the release workflow that uses most of them.
- **Generated files.** When a Renovate pull request changes `go.sum`, `web/bun.lock`, the codec's `Cargo.lock`, `flake.lock`, or `Containerfile.taproot` (`THIRD_PARTY_NOTICES.md` records its `RUST_VERSION`), `.github/workflows/renovate-refresh.yml` regenerates `nix/vendor-hash`, `web/bun.nix`, and `THIRD_PARTY_NOTICES.md`, pushes them to the branch, and starts CI for the new commit. On any other branch, refresh them by hand as described above.

## Releases

[release-please](https://github.com/googleapis/release-please) prepares each release, and [`.github/workflows/release.yml`](.github/workflows/release.yml) builds and publishes it.

- **The release PR.** On every push to `main`, release-please opens or updates a pull request titled `chore: release taproot X.Y.Z`, which sets the version in `.github/.release-please-manifest.json` and in `web/package.json`, where the Nix flake reads it. A second job in the same workflow then writes the release's section into `CHANGELOG.md` on the PR's branch, with `scripts/taproot/release-changelog.sh`. The section lists taproot's own Conventional Commit subjects since the previous release: `feat` under Added, `fix` under Fixed, `perf` under Performance, and `revert` under Reverted. Other types are left out. A `!` after the type, or a `BREAKING CHANGE:` footer, also lists the change under Breaking changes. Upstream commits that a sync merged are left out; when the release includes a sync, one Upstream line names the CLIProxyAPI commit it merges. The list in the PR's description is release-please's and still counts upstream commits. The `CHANGELOG.md` diff is what ships.
- **Versions.** release-please reads the whole history, so it picks the version from every commit since the previous release, upstream commits included. Before 1.0, a breaking change or a `feat` raises the minor version, and a `fix`, `perf`, or `revert` raises the patch version. While no commit of those types has landed, release-please opens no release PR. To choose the version yourself, add a `Release-As: X.Y.Z` footer to a commit on `main`.
- **Notes by hand.** Some changes need more than a commit subject, such as a renamed setting or an upgrade step. Write those notes under `## Unreleased` in `CHANGELOG.md`, in the same change. Before you merge the release PR, move them into the new release's section on the PR's branch, and delete the empty `## Unreleased` heading. The workflow rewrites that branch whenever `main` moves, so make this edit last.
- **Publishing.** Merging the release PR tags `taproot-vX.Y.Z` on the merge commit and creates a draft GitHub release, and the release-please workflow starts `release.yml` on that tag. `release.yml` then checks that the version has a `CHANGELOG.md` section, and stops before it pushes anything when it has none. It builds `linux/amd64` and `linux/arm64` on native runners. It runs the codec tests on both, and each architecture decodes request-log bytes the other stored. It pushes `ghcr.io/265866/taproot` with the tags `X.Y.Z` and `sha-<commit>`, an SBOM, build provenance, a GitHub attestation, and a keyless cosign signature. It also tags `X.Y` when no newer `X.Y.*` release exists, and `latest` when no newer release exists at all. Last, it publishes the release with `taproot-X.Y.Z-linux-amd64.tar.gz`, `taproot-X.Y.Z-linux-arm64.tar.gz`, `SHA256SUMS`, and the tarballs' attestation, `taproot-X.Y.Z.sigstore.json`. The release notes are the version's `CHANGELOG.md` section and the oldest glibc the binaries run on. The binaries link against glibc from the image's Debian base (glibc 2.34 for Debian 12), so they do not run on older distributions or on musl ones such as Alpine; the image runs there.
- **Nix cache.** For each release, `release.yml`'s `nix-cache` jobs build the flake's `taproot` package for `x86_64-linux` and `aarch64-linux`, push it to the Cachix cache that [Install](docs/install.md#use-the-binary-cache) names, and pin it as `taproot-<system>`, which keeps three revisions. They skip prereleases. They push with the repository secret `CACHIX_AUTH_TOKEN`, a token with write access to that cache only, which you create in the cache's settings on [app.cachix.org](https://app.cachix.org). A failed push does not stop the release; re-run the failed jobs.
- **Release candidates.** To test a release before you merge its PR, push a tag with an `-rc.N` suffix on the commit to test. The tag runs the `release.yml` of that commit. A candidate's image gets only its version tag and its `sha-` tag, never `X.Y` or `latest`. Its GitHub release is a prerelease, with the `## Unreleased` section as its notes. Give each new candidate the next number rather than moving a tag.

  ```sh
  git tag taproot-v0.2.0-rc.1 <commit>
  git push origin taproot-v0.2.0-rc.1
  ```

- **Re-running.** To rebuild and republish an existing tag, for example after a failed run, run the release workflow on the tag itself, with `gh workflow run release.yml --ref taproot-vX.Y.Z -f tag=taproot-vX.Y.Z` or from the Actions tab with the tag chosen under "Use workflow from". The signatures name the ref the run started on, so `release.yml` refuses a run that started on a branch. A rebuild is not byte-identical (the provenance records build times, and the image installs packages at build time), so the tags move to a new digest, and hosts that update automatically on that track restart once for the same version. Re-running a release older than the newest one republishes its own tags, but leaves `X.Y`, `latest`, and the latest GitHub release on the newer one.
- **Repository settings.** release-please opens its PR with the workflow's `GITHUB_TOKEN`, which needs "Allow GitHub Actions to create and approve pull requests" under Settings, Actions, General. GitHub starts no workflow for a PR that token opens, so CI does not run on the release PR, which changes only `CHANGELOG.md`, the manifest, and the version in `web/package.json`.

To check a published release, follow [Verify a release](docs/verifying-releases.md).

## Demo data and screenshots

`internal/taproot/demo` seeds a data directory with synthetic accounts, 30 days of usage, quota history, request logs, and backups, all written through taproot's own ingest, request-log, and backup code. It also serves a fake tailscaled with a small tailnet, so the Access page has devices. The screenshots in the README and in `docs/dashboard.md` come from it.

```sh
VERSION=X.Y.Z bash scripts/taproot/build-web.sh   # embed the dashboard, labelled with the coming release
bash internal/taproot/demo/run.sh                 # seed a temporary directory and serve it on http://127.0.0.1:8399
bash internal/taproot/demo/run.sh --capture       # rewrite docs/screenshots/*.png, then stop
```

Without `VERSION`, the sidebar shows the `git describe` version, such as `0.4.0-32-gaa501c13b`.

- **Nothing leaves the machine.** The demo config sends every outbound request to a dead loopback proxy, the quota poller is off, and the credentials are fake. Alerts are on with a fake webhook, and `run.sh` sends their deliveries to the dead proxy too, so the Dashboard shows alerts failing to deliver.
- **Needs you.** The demo also has a Codex account signed out three hours ago, a failed scheduled backup, and an open access request. Its pending refresh-journal claim (see "Backups" in `DESIGN.md`) makes the server mark the account for sign-in at start, without contacting OpenAI. `run.sh --degraded` adds a quarter hour in which a fifth of Claude requests fail and the Claude pool runs low, for the degraded Dashboard; each of those failures has a request log, so "See failures" opens them. `run.sh --all-clear` leaves those out, with every account signed in, no access request, no alerts webhook, and backups on time, so Needs you is empty. `run.sh --first-run` writes only the config, as a new server has it, for the Dashboard's setup checklist.
- **Same data every run.** The generator uses a fixed seed, and every timestamp is an offset from a start time computed from the current time, so each run produces the same history shifted to end now.
- **Privacy check.** Before each screenshot, `capture.ts` refuses the page if it shows an email address outside `example.com` and `example.org` or a GitHub login the demo does not have, an IPv4 address outside `100.64.0.x` and the documentation range `192.0.2.x`, an IPv6 address outside the documentation range `2001:db8::/32`, a MagicDNS name outside `tailnet-0000.ts.net` and `tailnet-1111.ts.net`, a Tailscale stable ID that is not one of the demo's, or a home-directory path. `internal/taproot/demo/privacy.ts` holds the rules, and `privacy.test.ts` tests them. Pass `--deny a,b` to refuse extra strings, such as your user name. Run it from a directory whose path does not contain your user name, or the Settings page shows that path. On Windows, `subst T: <temp dir>` then `--dir T:/taproot-demo` works.
- **Three demos.** `--capture` seeds and captures the default demo, then the `--degraded` one, then the `--first-run` one, each on a fresh data directory. The default demo gives every page, and the other two give `dashboard-degraded` and `dashboard-first-run`. To recapture only one of those two, pass its flag with `--capture`. `internal/taproot/demo/shots.ts` lists the shots, and `shots.test.ts` checks that every image the docs show is one the capture writes.
- **The tailnet address.** The browser opens the demo as `server.tailnet-0000.ts.net`, the demo server's MagicDNS name, so the first-run snippets show the address another device would use.
- **Two sizes.** `--capture` writes each page at a desktop size as `<page>.png` and at a phone size, 390 by 844 pixels, as `<page>-mobile.png`. Pass `--chrome <path>` to use a browser other than the installed Chrome.
- **Read the images** before committing them. `build-web.sh` rewrites `internal/taproot/web/dist/index.html`; restore it with `git checkout` before you commit. The chunks it writes to `internal/taproot/web/dist/assets/` are ignored by git.
