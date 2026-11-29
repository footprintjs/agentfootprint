# Contributing to agentfootprint

Thank you for your interest in contributing!

## Getting Started

```bash
git clone https://github.com/footprintjs/agentfootprint.git
cd agentfootprint
npm install
npm run build
npm test
```

## Development

```bash
npm run build      # CJS + ESM
npm test           # vitest (4090 tests)
npm run lint       # eslint
npm run format     # prettier check
npm run test:watch # watch mode
```

### Docs-truth check

`npm run docs:truth` answers "do the docs describe what the code actually does?"
for every symbol in the real export map and every event in `ALL_EVENT_TYPES`, and
runs in CI.

It is a **ratchet, not a gate**. Hundreds of pre-existing doc gaps are recorded
in `docs/docs-truth/baseline.json` and pass happily; it fails only when the gap
gets bigger, or when the published docs point a reader at something that does not
exist (that class is never baselined). If it fails on your PR, either describe
the new export in prose on a page under `docs-next/content/docs`, or accept the
debt consciously:

```bash
npm run docs:truth:baseline   # re-record docs/docs-truth/baseline.json
```

The re-baseline lands as a reviewable diff, so new debt is visible rather than
silent. `npm run docs:truth:exercise` refreshes the reference-run evidence behind
the "exercised" column by running every `examples/` script — no credentials
needed, and it never reads any. The human-readable findings are a
derived report, not a committed file: `npm run docs:truth:report` writes
`docs/DOCS_TRUTH_REPORT.md` locally, and CI's `docs-truth` job attaches it to each run.

## Project Structure

```
src/
├── core/            → LLMCall, Agent, RunnerBase, defineTool, flowchartAsTool, outputSchema, pause
├── core-flow/       → Sequence, Parallel, Conditional, Loop, workflow, graph compositions
├── patterns/        → selfConsistency, reflection, debate, mapReduce, tot, swarm
├── lib/             → injection-engine, mcp, rag, lazyRequire
├── adapters/        → LLM providers (Anthropic, OpenAI, Bedrock, Mock, Browser*) + memory + observability + port types
├── recorders/       → core (Context, Cost, Agent, Composition, Eval, …) + observability (Boundary, Flowchart, LiveState, Logging, Thinking) recorders
├── events/          → typed event vocabulary, payloads, registry, EventDispatcher
├── memory/          → defineMemory, stores, pipelines, beats/facts/causal/embedding strategies
├── strategies/      → grouped-enabler strategy interfaces + default sinks (observability, cost, live-status, lens)
├── cache/           → prompt/response caching
├── bridge/          → event meta + run-context bridge to footprintjs
├── resilience/      → withRetry, withFallback, withCircuitBreaker
├── reliability/     → reliability rules, circuit breaker, validation
├── security/        → PermissionPolicy, permission checking, redaction
├── tool-providers/  → staticTools, gatedTools, skillScopedTools
├── hosting/         → AgentHost + SessionLifecycle ports, nodeHost, memorySessions, standingAgent
├── thinking/        → provider thinking-block handlers
├── locales/         → message catalogs (commentary + thinking)
├── lib/            → leaves every layer shares (conventions.ts: stageRole, milestoneFor, injection keys)
└── *.ts             → subpath barrels (providers, llm-providers, observe, stream, status, …)
```

## Pull Request Checklist

- [ ] `npm run build` passes
- [ ] `npm test` passes
- [ ] `npm run lint` passes
- [ ] No `any` casts unless unavoidable (document why)
- [ ] New features have tests (5+ patterns)
- [ ] JSDoc on public APIs (it IS the API reference — generated, never hand-written)
- [ ] A `.changes/*.md` fragment when `src/` changed ([format](.changes/README.md)) — never edit `CHANGELOG.md` or the version by hand
- [ ] `npm run docs:regen` run and its output committed

## Releasing

**Releases are automatic, through a release pull request.**

1. Merging a PR that carries a `.changes/` fragment starts the Release workflow. It computes the
   next version from the fragments, writes the CHANGELOG entry, bumps `package.json`,
   regenerates every generated doc, and opens (or updates) **one** PR, `chore: release vX.Y.Z`,
   from the branch `release/next`. If fragments arrive while that PR is open, the
   workflow retains the exact proposed update for the release operator to authorize
   from the run summary. The replacement needs its own review and checks.
2. That PR runs the full CI, except the docs-site build (`docs`), which it skips: the website
   never holds up a release. It waits for an exact-head review and all required checks before a **squash merge**.
3. Its merge builds the package from the exact release tree, checks its packaging (publint,
   attw, the packed ContextFootprint consumers), tags, creates the GitHub release and publishes
   to npm with provenance — each step only if the one before succeeded. The other gates do not
   run a second time when the release PR's CI already passed them on that exact tree. When the
   workflow cannot show that (main moved after CI ran, CI was not green, the commit is not the
   release PR's merge), it runs every gate first, as before. A red gate publishes nothing; fix
   it with a normal PR and the version publishes when that merges (or re-run the failed job).
4. Once npm has the version, the Deploy Docs workflow builds and deploys agentfootprint.dev. A
   site problem — an export over its budget, docs-next unable to install — delays only the
   website: fix it and run **Actions → Deploy Docs** again. No new version is needed. Every
   other PR still builds the site and checks its budget, so growth shows up in the PR that
   causes it.

Start it by hand with **Actions → Release → Run workflow** or
`gh workflow run publish.yml -f bump=minor` (e.g. to force a bigger bump). `npm run release`
(scripts/release.sh) pushes to `main` directly, so it stops working once `main` is protected.

### Release candidates

Use **Actions → Release → Run workflow** on main with **rc** enabled. The current
stable version must already be tagged and fragments must be waiting. All release
gates run on unchanged main. Only the staging package version changes before pack;
the workflow publishes a GitHub prerelease and npm next. No RC commit, proposal,
docs deployment or follow-up dispatch is made.

Both stable and RC routes use npm 11.19.0 and pack once with lifecycle scripts
disabled. Build and publish inspect the canonical archive and compare every
manifest field except version with the pinned source. Publish uses exactly those
tarball bytes, without extracting them, in a separate empty directory; downloaded
siblings cannot become npm project configuration or change the manifest. Stable
supplies no tag override; only an RC supplies `--tag next`. Unsupported archive
formats or a missing/non-string version fail with a named refusal before npm.

The ordinary final release PR waits for exact-head review and every downstream PR
to be green against the RC. If source changed after the RC, cut a new candidate
first. **Squash-merge** the final release PR; rebasing a two-parent proposal would replay
prior proposals. The final route computes the stable version and consumes fragments as usual.

Normal Git pushes preserve prior proposals and require the expected old ref at
the write. A verified squash lets the next version start automatically.
If a push is acknowledged but creating the PR is uncertain, a later run
can reconcile a visible exact App PR. If no PR is visible, it preserves the
branch for the release operator to resolve. After fixing a failed release or
publish job, use **Re-run failed jobs**; tags/releases already present are skipped,
and npm refuses a duplicate version.

### Holding a release

While an open issue or pull request in this repository carries the label `hold-release`, the
Release workflow makes no tag, no GitHub release and no npm publish: the `hold` job stops a run that
starts during a hold, and the `release` job (before it tags) and the `publish` job (before the
publish command) each check again at their own "Refuse while a hold-release label is open" step,
which also catches a hold set while the build ran or before a "Re-run failed jobs". A hold does
not stop the release pull request being opened or updated, nor an ordinary merge: those stay green.
To hold, label an issue or pull request `hold-release` and say why in its text. To lift, remove the
label or close it. A blocked step prints "Hold check FAILED" and names the open items. A release
pull request (one that changes the version) is red while a hold is open. After lifting a hold, use
**Re-run failed jobs**. The label is exact apart from letter case, and nothing warns about a
misspelt one. Details and limits: footprintjs/ci
[`docs/HOLD.md`](https://github.com/footprintjs/ci/blob/b14f372d4c26e9f3059068b250544aa320b834aa/docs/HOLD.md).

### One-time setup: the release App

A PR opened with the workflow's own `GITHUB_TOKEN` runs no CI, so its required checks would
never report. The release PR is opened by a small GitHub App instead:

1. **Create the App** — GitHub → your org (footprintjs) → Settings → Developer settings →
   GitHub Apps → **New GitHub App**. Any name (e.g. `agentfootprint-release`); Homepage URL:
   the repo URL; **Webhook: uncheck Active**. Repository permissions: **Contents: Read and
   write**, **Pull requests: Read and write** (Metadata: read is added for you). "Where can
   this App be installed": **Only on this account**. Create it.
2. **Keys** — on the App's page, copy the **Client ID**, then **Generate a private key**
   (a `.pem` file downloads).
3. **Install it** — the App's page → Install App → footprintjs → **Only select repositories**
   → `agentfootprint`.
4. **Store them in the repo** — agentfootprint → Settings → Secrets and variables → Actions:
   - Variables tab → **New repository variable** `RELEASE_APP_CLIENT_ID` = the Client ID.
   - Secrets tab → **New repository secret** `RELEASE_APP_PRIVATE_KEY` = the whole `.pem`
     file's contents. Then delete the downloaded file.

The workflow never enables automatic merging or force-pushes a release proposal.

### Protecting `main`

Settings → Rules → Rulesets → **New branch ruleset**: target the default branch; enable
**Restrict deletions**, **Block force pushes**, **Require a pull request before merging**
(0 required approvals if you are the only maintainer — otherwise every release PR waits for
an approval) and **Require status checks to pass** with: `test (22)`, `test (24)`, `lint`,
`docs`, `generated`, `docs-links`, `docs-truth`, `coverage`, `changes`, `tested-tree`. The
release PR skips `docs` and `changes`, and an ordinary pull request skips `coverage` (it and the
test suite on Node 22 run on every push to main, on the release PR and on dependency PRs);
GitHub reports a job skipped by its `if:` as passing, so none of them holds a pull request up.
A release still needs `coverage` and both `test` checks to have passed (`publish.yml` · `verdict`). Leave the bypass list empty. Tags are not affected, so the Release
workflow can still tag and publish.

CI splits the test run across machines. `test (22)`, `test (24)` and `coverage` stay the required
names: each passes only when the `test-*` or `coverage-shard` jobs it needs all succeeded, so
those jobs need no entry of their own.

## Commit Messages

Follow conventional commits:

- `feat:` new feature
- `fix:` bug fix
- `docs:` documentation
- `refactor:` code refactor (no behavior change)
- `test:` tests only
- `chore:` build, CI, deps

## Reporting Issues

Use the issue templates on GitHub. Include:

- Version (`npm ls agentfootprint`)
- Provider (Anthropic/OpenAI/Bedrock/Ollama)
- Minimal reproduction code

## License

By contributing, you agree that your contributions will be licensed under MIT.
