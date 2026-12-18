import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

// WHERE THIS RUNS (from 2026-10-29): ci.yml's `docs` job, on every pull request
// except the release PR and on every push to main, and docs.yml before each
// deploy. NOT publish.yml any more: a red budget there kept 9.87.0, 9.92.0 and
// 9.101.0 off npm. Site growth is caught in the PR that causes it, and a red
// budget at deploy time leaves the website on its previous version — never a
// version off npm. The paragraphs below that call publish.yml the blocking
// copy of this check record the wiring of their day.

const outputRoot = path.resolve(process.argv[2] ?? 'out');
const failures = [];

const ROUTES = [
  {
    name: 'home',
    file: 'index.html',
    limits: { js: 235_000, css: 34_000, html: 30_000, requests: 20 },
    imagePreloads: { count: 2, bytes: 50_000 },
  },
  {
    name: 'features',
    file: 'features/index.html',
    limits: { js: 225_000, css: 25_000, html: 45_000, requests: 21 },
  },
  {
    name: 'how it works',
    file: 'how-it-works/index.html',
    // RAISED 2026-12-17 (HTML only, 20_800 -> 22_300): each run's record now
    // carries the model's own replies from the commit log (the tool call and the
    // answer, two lines per run) and the list of keys it holds but does not show
    // (the film's footnote; the records say it in grouped words, not key by key,
    // which alone measured 2.3 KB). Both ride the film's props and the records'
    // HTML and flight data. EXPORT=true measured HTML 21.8 KB; JS, CSS and requests
    // unchanged. About 2% over. Every other route's limits hold.
    // RAISED 2026-12-17 (requests 20 -> 22, CSS 34_200 -> 34_900) for the cinematic
    // desk film: its dark-room caption and stage styles are this page's own small
    // stylesheet (cinematic.css, about 0.7 KB gzip), one more critical request, as
    // how-it-works.css is shared with How we debug and How it stands. three.js and
    // the scene still load late in the film's own chunk. EXPORT=true measured HTML
    // 20.5 KB, modern JS 212.1 KB, CSS 34.2 KB, 21 critical requests. CSS about 2%
    // over; one spare request. Every other route's limits hold.
    // RAISED 2026-12-16 (CSS 33_300 -> 34_200, HTML 20_600 -> 20_800) for the clay
    // floor (the 2D canvas film became a three.js scene in the vizfootprint style).
    // three.js loads late, in the film's own chunk, so it is not on this row.
    // EXPORT=true measured HTML 20.4 KB, modern JS 211.4 KB, CSS 33.5 KB (the step
    // cards and the account rows), 19 critical requests. Each limit is about 2%
    // over; one spare request. Every other route's limits hold.
    // ADDED 2026-12-16 with the route (the scroll film over five recorded runs and
    // its plain-text records). EXPORT=true measured HTML 20.2 KB, modern JS
    // 210.1 KB, CSS 32.6 KB, 19 critical requests.
    limits: { js: 214_500, css: 34_900, html: 22_300, requests: 22 },
  },
  {
    name: 'how we debug',
    file: 'how-we-debug/index.html',
    // ADDED 2026-12-17 when the page became the clay floor film (the same set as
    // How it works: shared pieces in components/home/clay/, three.js in the film's
    // own late chunk, so not on this row). EXPORT=true measured HTML 14.5 KB, modern
    // JS 210.5 KB, CSS 34.3 KB, 20 critical requests (the page it replaced: HTML
    // 9.6 KB, JS 216.5 KB, CSS 34.2 KB, 21 requests). Each limit is about 2% over;
    // one spare request. Every other route's limits hold.
    // RAISED 2026-12-17 (HTML only): the reads section now shows servedAt's whole
    // return instead of a trimmed copy; measured HTML 16.3 KB, the rest unchanged.
    limits: { js: 214_700, css: 35_000, html: 16_700, requests: 21 },
  },
  {
    name: 'how it stands',
    file: 'how-it-stands/index.html',
    // ADDED 2026-12-17 when the page became the clay floor film (the third of the
    // internals set beside How it works and How we debug; three.js in the film's own
    // late chunk, so not on this row). The HTML carries nine recorded runs twice:
    // as text below the film, and as the film's data. EXPORT=true measured HTML
    // 32.8 KB, modern JS 215.6 KB, CSS 34.4 KB, 21 critical requests. Each limit is
    // about 2% over; one spare request. Every other route's limits hold.
    limits: { js: 220_000, css: 35_100, html: 33_500, requests: 22 },
  },
  {
    name: 'context story',
    file: 'context-engineering/index.html',
    // RAISED 2026-10-29 (context story modern JS gzip 225_000 -> 230_000), for the
    // next 16.3.8 -> 16.4.3 security bump (Dependabot alerts 71-73): the route
    // measured 225.7 KB with EXPORT=true. 230_000 is about 2% over. Owner-approved
    // raise; cleanup planned. Every other limit holds.
    limits: { js: 230_000, css: 25_000, html: 45_000, requests: 21 },
  },
  {
    name: 'docs',
    file: 'docs/index.html',
    limits: { js: 235_000, css: 20_000, html: 50_000, requests: 22 },
  },
  {
    name: 'skills guide',
    file: 'docs/build/skills-explained/index.html',
    limits: { js: 240_000, css: 20_000, html: 80_000, requests: 24 },
  },
];

// RAISED 2026-11-14 for #364's retained-source guide and 16 new public API pages,
// under the existing named-feature growth rule. Clean EXPORT=true measurements:
// base 192f2b9: 2,485,293 B gzip, 10,033,603 B raw, 1,199 search records;
// feature: 2,495,731 B gzip, 10,087,580 B raw, 1,218 records. The +10,438 B gzip
// is documented surface, not browser runtime growth. 2,550,000 B is ~2% above
// that measurement. Raw/record, route, runtime and deferred-demo limits hold.
// RAISED 2026-10-29 (search gzip), for #248 (mcpClient reads every page of a
// paged tool list: the McpToolListIncompleteError, McpOutputUncheckedError and
// McpJsonSchemaValidator section of build/mcp-client) and #251 (the gateway's
// cancellation guarantee in infrastructure/tools-and-gateways and
// identity-and-credentials), under the owner's 2026-09-27 named-growth rule.
// Main at 76b0e123 already sat within 1 KB of the 2,435,000 B ceiling (CI
// 2.43 MB), so each branch crossed it alone. EXPORT=true measured #248 at
// 9,851,842 B raw, 2,437,745 B gzip, 1,166 records, and #251 at 9,845,047 B raw,
// 2,435,457 B gzip, 1,166 records. 2,490,000 B is about 2% over the larger.
// Export, route and other search limits hold.
// RAISED 2026-10-23 (search gzip), for PR 4's typed-negative delivery guide,
// example and four public API types, under the owner's 2026-09-27 named-growth
// rule. EXPORT=true measured 9,656,244 B raw, 2,386,208 B gzip, 1,154 records:
// 6,208 B over the former 2,380,000 B ceiling. The new 2,435,000 B limit leaves
// about 2% over that measurement. Export, route and other search limits hold.
// RAISED 2026-10-19 (search gzip), for the findings reference-admission guide,
// under the 2026-09-27 named-growth rule. The public 10.8.1 index round-trips
// byte-identically through the same Fumadocs/Orama API: 2,321,884 B gzip,
// 9,411,993 B raw, 1,148 records. Adding the guide's three records measures
// 2,331,128 B gzip, 9,443,571 B raw, 1,151 records, matching CI's 2.33 MB
// failure against 2,325,000 B. Keep the complete guide and every search field;
// 2,380,000 B leaves about 2% over the measured index. Other limits stay put.
// RAISED 2026-10-15 (search gzip), for the AG-UI adapter: its docs page
// (infrastructure/ag-ui — the mapping, what reaches a browser, continuation,
// sub-agents, ids, redaction), under the 2026-09-27 ruling. CI measured the
// branch with EXPORT=true at 2,277,700 B gzip (9.14 MB raw, 1,121 records)
// against the 2.255 MB ceiling; main measured 2.24 MB. ~2% over the
// measurement, the rule every raise here follows.
// RAISED 2026-10-07 (search gzip), for the recordings performance packet:
// owner-approved raise under the 2026-09-27 ruling; docs-site cleanup planned.
// CI measured the branch with EXPORT=true at 2.21 MB gzip (8.98 MB raw, 1,125
// records) against the 2.205 MB ceiling: the packed-recording section of the
// recordings page (pack, read back, the expansion bound), the transformHash
// paragraph of the time-travel page, and the two new API pages. ~2% over the
// measurement, the rule every raise here follows.
// RAISED 2026-09-30 (search gzip): the publish run for the time-axis and
// person-values release measured 2.16 MB gzip across 1,058 records against a
// 2.155 MB ceiling, so the package was tagged but not published. ~2% over the
// measurement, the rule every raise here follows. Owner-approved raise;
// docs-site cleanup planned.
// RAISED 25 Nov 2026 (search gzip 2_550_000 -> 2_800_000) by owner decision, about 10% headroom
// so the next few pull requests do not trip it. Clean EXPORT=true measurements: main at 7ab1d86a
// 2,547,461 B gzip, 10,263,949 B raw, 1,118 records; the saved-recording reader branch 2,551,142 B
// gzip, 10,280,335 B raw, 1,120 records. Reducing the site's size is tracked as a separate task.
const SEARCH_LIMITS = { raw: 12_000_000, gzip: 2_800_000, records: 2_000 };
// Search gzip raised 2.11 -> 2.155 MB (2026-09-27) — growth this release can
// name: the answer's standing (`assessAnswer()` / `agent.assessment()`), its
// section on the recordings page and its Agent API entry. Measured with
// EXPORT=true on the change: 2,111,307 B gzip (8.54 MB raw, 1,023 records),
// 1.3 KB over the old ceiling; CI measured the same 2.11 MB. ~2% headroom, as
// every raise here.
// Search gzip raised 2.06 -> 2.11 MB (2026-09-25). The docs/guides/ migration is
// complete: the last guides (streaming, recorders, security, prompt-injection,
// adapters, AgentCore, instructions, quick-start) were folded into existing
// site pages and the folder was deleted, which measured 2.07 MB gzip over 1,020
// records. ~2% headroom, deliberately thin — nothing is left to migrate, so
// the next raise should be growth a release can name.
// Earlier: raised 2.00 -> 2.06 MB (2026-09-25) when the tool-catalog lint guide
// and the audit-bundle threat model moved from docs/guides/ onto the site.
// Raised for 9.57.0. The generated API reference had been three releases
// stale (the 9.53.0 semantics surface was never regenerated), so this
// release's regeneration added 25 pages at once and the export crossed both
// ceilings — 6,514 files and 127.13 MB of duplicate sibling RSC payloads.
// The ceiling is a RATCHET against growth nobody noticed, and this growth is
// API pages the generator already owed; raising it is the honest response,
// reverting to a lying API reference is not. Headroom is deliberately thin
// so the next unnoticed jump still trips it.
// Raised for 9.74.0 — and the RATCHET WORKED, but nobody was watching it.
// The 132 MB ceiling was first crossed on 2026-08-26 (132.68 MB), which means
// the docs site stopped deploying two days and three releases before anyone
// noticed: 9.72.0 and 9.73.0 both shipped to npm while the published site sat
// stale, because this job fails independently of the publish job and its red
// was nobody's notification. The measured history, from the CI logs:
//   2026-08-26  132.68 MB  first crossing — site goes stale from here
//   9.72.0      133.73 MB
//   9.73.0      133.73 MB
//   9.74.0      133.97 MB  (+0.24 MB — the Foundry/Azure doc pages)
// So 1.73 MB of the overage predates this release and 0.24 MB is its own.
// The growth is real prose on real pages, amplified the way this metric always
// amplifies: every route's RSC payload re-embeds the shared nav/ToC tree, so a
// few KB of new headings is multiplied across 627 sibling pairs.
// Raising it is the honest response — a stale published site is a worse lie
// than a bigger export — but a ceiling that goes red unwatched is only half a
// ratchet, so the real follow-up is making this job's failure visible.
// Raised for 9.78.0 — the SAME failure, a second time, exactly as the block
// above predicted. That follow-up ("making this job's failure visible") was
// never built, so nothing watched the ratchet again: on 9.76.0 all FOUR
// ceilings in this file crossed at once, and the published site then sat stale
// through 9.76.1, 9.77.0 and 9.78.0 while every npm publish went green, because
// Deploy Docs fails independently of Publish to npm. Measured, from the CI logs
// of the Deploy Docs runs themselves:
//   9.75.0   2026-08-28 14:47   672.11 MB   6,684 files   134.02 MB dup   403.7 KB demo   GREEN
//   9.76.0   2026-08-28 16:32   724.51 MB   6,994 files   144.99 MB dup   405.1 KB demo   <- all four cross
//   9.76.1   2026-08-28 17:38   724.52 MB   6,994 files   145.00 MB dup   405.1 KB demo
//   9.77.0   2026-08-30 04:47   730.04 MB   7,024 files   146.20 MB dup   406.0 KB demo
//   9.78.0   2026-08-30 06:29   749.05 MB   7,134 files   150.29 MB dup   408.9 KB demo
// 9.76.0 is +52.40 MB and +310 files by itself. A docs route is 9 files, so
// that is ~34 new routes — the runbook-as-tool family: one hand-written page
// plus the API-reference pages the generator derives from the new exports in
// dist/ at build time. And a docs route costs ~1.07 MB of export on its own:
// index.html (avg 427 KB) + index.txt + __next._full.txt (223 KB each, and
// byte-identical to each other) + the /docs layout segment, which is a
// byte-identical 165 KB copy of the shared nav tree written into EVERY route
// directory. That is the amplification this metric always shows: a new page
// pays ~1 MB for itself, and again a little inside every other page's embedded
// nav. The remaining three releases are the ordinary version of the same thing.
// Raising is the honest response — a stale published site is a worse lie than a
// bigger export — and the headroom stays deliberately thin (~2%, roughly one
// release of growth at the rate above), so the next unnoticed jump still trips
// it. What is different this time is that the jump can no longer go unnoticed:
// .github/workflows/publish.yml runs this exact check inside the job the npm
// publish `needs:`, so a red budget now blocks a release, and ci.yml's docs job
// runs it on every push and PR so the red lands in the check people already
// read. Those two workflow comments state precisely what that does and does not
// guarantee. Whether to keep raising or to shrink the export is still open —
// the 261.85 MB of exact-duplicate content this export contains (35.1% of it,
// 110.40 MB of which is that one 165 KB layout segment, repeated 669 times) is
// where any trim starts.
//
// LOWERED for 9.81.0 — the first entry in this block that goes DOWN, because the
// trim the paragraph above was waiting for happened. It started where that
// paragraph said to start: with the duplicates. Next writes a
// `__next._full.txt` beside every route's `index.txt`, byte-identical to it —
// the whole-page RSC payload under the segment-cache name `/_full` — and in a
// STATIC EXPORT nothing ever fetches it. docs-next/scripts/prune-export.mjs
// deletes it as the build's `postbuild` step, so every path that builds this
// export (docs.yml, ci.yml, publish.yml, a laptop) ships and measures the same
// pruned tree. That script carries the three independent lines of evidence, the
// risk of a future Next changing its mind, and the symptom that would show it
// had. Read it before changing anything here.
//
// Measured on this commit, same build, immediately before and after that step:
//                       before        after
//   export bytes        756.31 MB     604.44 MB   (-151.87 MB, -20.1%)
//   export files        7,174         6,498       (-676)
//   duplicateRscBytes   151.87 MB     0 B         (676 pairs -> 0)
//   demo async gzip     408.9 KB      408.9 KB    (unchanged, and see below)
//
// The ceilings come down with it, because headroom the prune buys is not
// headroom to spend. Leaving 765 MB standing over a 604 MB export would have
// bought 160 MB of silence — three 9.76.0-sized releases — and this file's whole
// history is about growth that nobody was watching. The new numbers keep the
// same deliberately thin ~2% the raises used, which at today's per-route cost
// (~0.85 MB and 8 files, down from ~1.07 MB and 9) is about fourteen new docs
// routes before somebody has to look again.
//
// duplicateRscBytes STAYS a live check, at a measured zero, on purpose. A metric
// that reaches zero and is then deleted cannot tell you when it comes back. Two
// things make it non-zero again and both deserve a stop: the prune stopped
// running (a dropped `postbuild`, or someone building with `npx next build`
// instead of `npm run build`), or Next changed what it writes and the pruner's
// byte-identity test no longer matches it. First case, run
// `npm run prune:export`; second case, re-read the evidence at the top of
// prune-export.mjs before assuming anything is still safe to delete.
// Raised for 9.87.1: export 615.74 MB / 6,581 files / 911 search records at the
// last green publish (9.86.1) -> 621.21 MB / 6,617 files / 917 records on the
// 9.87.0 release commit, which failed this gate and therefore never reached
// npm. The growth is six new routes — the time-travel guide
// (docs/debug/time-travel.mdx) and the API routes for milestoneStops,
// milestoneStopsStrategy, milestoneOf and their types — at ~0.91 MB and 6
// files per route, which is the per-route cost the paragraph above measured.
// The old ceilings had 1.26 MB and 3 files of headroom left: the ~2% margin
// had been spent one route at a time across 9.86.x with nobody re-reading this
// comment. Same rule as every raise here: ~2% over the measured export, so
// about fourteen more routes before somebody has to look again — and the
// thing to look at then is the per-route cost, not the ceiling.
//
// Raised for 9.88.0: measured export 658.46 MB / 6,851 files on this release
// commit, up from the 634.00 MB / 6,750 file ceiling above — which itself had
// no headroom left for this release's growth. The growth is 29 new API doc
// routes for the receipt-at-the-stop exports — epochAt, epochLocations,
// keyedFold, messageDigestInput, receiptAt, receiptHash, servedAt,
// servedViews, and milestoneOf/milestoneStops/milestoneStopsStrategy (the
// 9.87.0 exports whose API pages had never actually been generated until this
// build caught them up) — plus their eleven interface/type-alias/variable
// pages, at the same ~0.91 MB and 6 files per route this file has measured
// since 9.87.1. Same rule as every raise here: ~2% over the measured export,
// so roughly fourteen more routes before somebody has to look again — and the
// thing to look at then is still the per-route cost, not the ceiling.
// Context walkthrough + regenerated 9.98.0 dataset/reference API documentation:
// measured 6,998 exported files (the new story route contributes eight). Keep
// twelve files of headroom; byte, per-route and duplicate-payload limits stay put.
// RAISED for 9.101.1 — files only. The findings ledger (9.101.0, steps 2 and 3)
// added public exports whose generated API-reference routes took the export to
// 7,102 files (CI measured, 648.21 MB, duplicate RSC pairs 0); the bytes ceiling
// still holds. 9.101.0's publish workflow failed on this line before publishing,
// so that version never reached npm and 9.101.1 is the same library. The new
// files ceiling keeps the same thin ~2% headroom over what was measured.
// RAISED for 9.113.0 — bytes and files. Measured on the release commit with
// EXPORT=true: 672.17 MB across 7,249 files (duplicate RSC pairs 0), against
// 672.00 MB / 7,250 — the byte ceiling had 0.17 MB too little, the file ceiling
// one file of room. The growth since 9.101.1 is the API-reference routes of
// 9.102–9.113 (9.113.0 alone adds TryInsteadTool and UnsettledByAbsenceRow and
// regenerates the pages whose source moved) plus the pages the 9.102–9.112
// features added. Same rule as every raise here: ~2% over the measured export
// (686 MB, 7,400 files); the thing to watch is still the per-route cost.
// RAISED for describedResult() — bytes only. Measured with EXPORT=true on the
// change: 686.02 MB across 7,313 files (duplicate RSC pairs 0), against the
// 9.118.1 tree measured the same way, same machine, the same day: 682.99 MB
// across 7,295 files. The ceiling was 0.02 MB short. The +3.03 MB is two new
// API routes (describedResult 0.80 MB, DescribedResultDeclaration 0.80 MB;
// the nested camelCase shapes are inlined on purpose so they add no more),
// their two entries in the nav tree all 781 routes embed (+344 B per copy of
// the 153.6 KB tree, in each route's payload files and page), and the docs
// that change adds: the result-helper table with the three captured model
// views on the Tools page, and the Described tool results page. The shrinks
// on offer would have deleted exactly that — the docs the change exists to
// add, or the declaration type every other mint exports — so this is the
// raise, with the measurement beside it. The file ceiling still holds (7,313
// of 7,400). Search gzip still holds too, but thinly: 2,107,287 of 2,110,000
// bytes. Same rule as every raise here: ~2% over the measured export.
// RAISED 2026-09-28 for the merge of honesty step 6 (the answer layer, 9.124.0)
// into step 7b (the results layer) — files only; owner-approved raise;
// docs-site cleanup planned. Measured after a clean rebuild (out/ and .next/
// removed first), EXPORT=true: 699.52 MB across 7,410 files, duplicate RSC
// pairs 0 — each layer alone fitted (7,383 files on step 7b), together they
// cross by 10 API pages. ~2% over the measured file count, the rule every
// raise here follows. Bytes still hold, thinly (699.52 of 700 MB).
// RAISED 2026-09-28, bytes, for the same merge: CI measured 701.60 MB across
// 7,411 files (the local clean build read 699.52 MB). Owner-approved raise
// (owner confirmed 2026-09-28); docs-site cleanup planned. ~2% over the CI
// measurement, the rule every raise here follows.
// LOWERED 2026-09-29, bytes: 716 MB -> 210 MB — the docs-site cleanup the two
// raises above were waiting for. Measured: every page of the export carried the
// whole sidebar tree, and the tree listed each of the ~680 generated API
// symbols (Fumadocs files the unlisted API root under `fallback`, which it
// serializes too), so a 12 KB API page shipped ~890 KB and a guide page ~1 MB.
// The layout now passes each page a tree without the symbol pages
// (lib/api-tree.mjs · splitApiTree; scripts/test/api-tree.test.mjs): guide
// pages get the guides, API pages get the API kinds, each kind's index page
// lists its symbols, and every symbol keeps its URL. Clean rebuild with
// EXPORT=true: 205.33 MB across 7,450 files (was 699.52 MB). ~2% over, as every
// ceiling here — a growth past it is a real regression, not this tree again.
// RAISED 2026-09-29, files only, for the declared dataset time axis — PENDING
// OWNER APPROVAL (a separate commit so it can be dropped). Measured: 7,612
// files, 206.19 MB, duplicate RSC pairs 0 (EXPORT=true, fresh worktree). The
// change adds nine public symbols (DatasetTimeAxis, readTimeAxis,
// describeTimeAxis, timeAxisIssues, TimeAxisReading, TimeAxisUnit,
// TimeAxisAggregate, TIME_AXIS_UNITS, TIME_AXIS_AGGREGATES), ~7 export files
// per API route; main already sat ~11 files under the old ceiling, so even one
// new symbol page with its siblings crosses it. ~2% over the measurement.
// RAISED 2026-09-30, bytes and files, for the time layer (steps T1-T5b):
// owner-approved raise. Measured after a clean rebuild (out/ and .next/
// removed first), EXPORT=true: 214.38 MB across 8,107 files, duplicate RSC
// pairs 0. The layer adds 54 generated API pages (the clock, the reader port
// and resolver, the time ask and its MCP elicitation, a tool's period forms
// and facts, the ledger rows, the axis view) plus the hand-written Time guide
// page, ~6 export files per API route. ~2% over the measurement, the rule
// every raise here follows.
// RAISED 2026-10-07, bytes, for the recordings performance packet (incremental
// receipts, the event tail that keeps a run's start, packed recordings and the
// bound on what a packed one may expand to): owner-approved raise under the
// 2026-09-27 ruling; docs-site cleanup planned. CI measured the branch with
// EXPORT=true at 219.04 MB across 8,206 files (duplicate RSC pairs 0), 0.34 MB
// over the old ceiling: two generated API pages (transformHashOf,
// TRANSFORM_HASH_PREFIX) and the packed-recording sections of the recordings
// and time-travel pages. ~2% over the measurement, the rule every raise here
// follows.
// RAISED 2026-10-17, bytes only, owner-approved for the required-evidence gate's
// three generated API pages. After shortening the runnable example's displayed
// region, EXPORT=true measures 223.63 MB across 5,639 files, duplicate RSC pairs 0
// (CI before that shortening: 223.65 MB). Owner approved a 224 MB total-export
// allowance; page, runtime JS, search, file-count and duplicate budgets stay fixed.
// RAISED 2026-10-18, bytes only, owner-approved for the shared artifact detail
// viewer's eight generated API pages. EXPORT=true measures 225.06 MB across
// 5,689 files, duplicate RSC pairs 0. The total allowance is 226 MB; page,
// runtime JS, search, file-count and duplicate budgets stay fixed.
// RAISED 2026-10-23, bytes only, for #198 (absent({ among }) and the overclaim
// gate: one section each on the tools, middleware and semantic-results pages,
// three generated API pages) and #199 (`Tool.search`: three new public names —
// ToolSearch, ComposedCoverage, isComposedCoverage, trimmed from ten — and one
// tools-page section). CI with EXPORT=true: main before both 225.92 MB across
// 5,674 files; #198 alone 226.57 MB across 5,692 files; #199 with #198 227.52 MB
// across 5,710 files, duplicate RSC pairs 0. Owner-approved raise under the
// 2026-09-27 ruling; docs-site cleanup planned. ~2% over the combined CI
// measurement, the rule every raise here follows: 232.1 MB. Files, deferred
// demo, page, runtime JS and duplicate budgets hold unchanged; search gzip holds
// at its ceiling, so the next docs page will need its own raise there.
// RAISED 2026-10-29, bytes only, for #257 (code in an answer: the "Show the
// script the answer was computed with" section of build/evidence-gate and ten
// generated API pages for its public types — ToolScript, ScriptRow,
// ScriptShownRow, ScriptLabel, ScriptBlockVerdict, ScriptsVerdict,
// UnmatchedReason, ShownScript, TurnEndScripts, ScriptTravelOptions), under the
// 2026-09-27 ruling (raise when it bites; docs-site cleanup planned). CI
// measured main at e1846a708 at 230.53 MB across 5,814 files, and the branch
// merged with main at 232.16 MB across 5,874 files (+60 files: ten API routes),
// duplicate RSC pairs 0, 0.06 MB over the old ceiling. ~2% over that
// measurement, the rule every raise here follows: 236.8 MB. Files, deferred
// demo, page, runtime JS, search and duplicate budgets hold unchanged.
// RAISED 2026-11-14 for #364's 17 new documentation routes, under the same
// named-feature rule. Clean EXPORT=true base 192f2b9: 234,386,606 B / 5,996 files;
// feature: 237,248,831 B / 6,098 files (+2,862,225 B, +102 files). Both exports
// have zero duplicate RSC bytes. 242,000,000 B is ~2% above the measured feature.
// File-count, duplicates, route/runtime and deferred-demo limits remain fixed.
// RAISED 25 Nov 2026 (bytes 242_000_000 -> 266_000_000) by owner decision, about 10% headroom
// so the next few pull requests do not trip it. Clean EXPORT=true measurements: main at 7ab1d86a
// 241,762,796 B across 6,169 files; the saved-recording reader branch 242,049,313 B across 6,181
// files. Reducing the site's size is tracked as a separate task. Other limits are unchanged.
const OUTPUT_LIMITS = { bytes: 266_000_000, files: 8_270, duplicateRscBytes: 0 };

function formatBytes(bytes) {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

function fail(message) {
  failures.push(message);
  console.error(`  FAIL ${message}`);
}

function assertAtMost(label, value, limit) {
  if (value > limit) fail(`${label}: ${formatBytes(value)} exceeds ${formatBytes(limit)}`);
}

function attribute(tag, name) {
  return tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i'))?.[1];
}

function resolveOutputAsset(url) {
  const pathname = decodeURIComponent(url.split(/[?#]/, 1)[0] ?? '').replace(/^\/+/, '');
  if (!pathname) return undefined;

  const candidates = [path.join(outputRoot, pathname)];
  const nextIndex = pathname.indexOf('_next/');
  if (nextIndex >= 0) candidates.push(path.join(outputRoot, pathname.slice(nextIndex)));
  const segments = pathname.split('/');
  if (segments.length > 1) candidates.push(path.join(outputRoot, ...segments.slice(1)));

  return candidates.find((candidate) => candidate.startsWith(outputRoot) && existsSync(candidate));
}

function gzipFile(file) {
  return gzipSync(readFileSync(file), { level: 9 }).byteLength;
}

function requiredOutputAsset(url, label) {
  const file = resolveOutputAsset(url);
  if (!file) fail(`${label}: cannot resolve exported asset ${url}`);
  return file;
}

function uniqueAssetBytes(urls, label, gzip = true) {
  const files = new Set(urls.map((url) => requiredOutputAsset(url, label)).filter(Boolean));
  return [...files].reduce((sum, file) => sum + (gzip ? gzipFile(file) : statSync(file).size), 0);
}

function hasLocalLink(html, route) {
  return [...html.matchAll(/<a\b[^>]*>/gi)].some(([tag]) => {
    const url = attribute(tag, 'href')?.replaceAll('&amp;', '&');
    return url?.startsWith('/') && !url.startsWith('//') && url.endsWith(`/${route}`);
  });
}

function hasEagerDemoAssets(html, demoPath) {
  return html.includes(`/${demoPath}assets/`) ||
    [...html.matchAll(/<(?:script|link|iframe)\b[^>]*>/gi)].some(([tag]) =>
      attribute(tag, 'rel') !== 'canonical' &&
      [attribute(tag, 'href'), attribute(tag, 'src')].some((url) => url?.includes(`/${demoPath}`)),
    );
}

function staticFallbackSection(html, id) {
  return [...html.matchAll(/<section\b[^>]*>[\s\S]*?<\/section>/gi)]
    .map(([section]) => section)
    .find((section) => attribute(section.slice(0, section.indexOf('>') + 1), 'id') === id);
}

function analyzeRoute(route) {
  const htmlFile = path.join(outputRoot, route.file);
  if (!existsSync(htmlFile)) {
    fail(`${route.name}: missing ${route.file}`);
    return;
  }

  const html = readFileSync(htmlFile, 'utf8');
  const scriptTags = [...html.matchAll(/<script\b[^>]*\bsrc=["'][^"']+["'][^>]*>/gi)].map(
    (match) => match[0],
  );
  const modernScripts = scriptTags.filter((tag) => !/\bnomodule\b/i.test(tag));
  const legacyScripts = scriptTags.filter((tag) => /\bnomodule\b/i.test(tag));
  const styles = [...html.matchAll(/<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi)].map(
    (match) => match[0],
  );
  const imagePreloadTags = [...html.matchAll(/<link\b[^>]*\brel=["']preload["'][^>]*>/gi)]
    .map((match) => match[0])
    .filter((tag) => attribute(tag, 'as')?.toLowerCase() === 'image');

  const scriptUrls = modernScripts.map((tag) => attribute(tag, 'src')).filter(Boolean);
  const legacyUrls = legacyScripts.map((tag) => attribute(tag, 'src')).filter(Boolean);
  const styleUrls = styles.map((tag) => attribute(tag, 'href')).filter(Boolean);
  const jsBytes = uniqueAssetBytes(scriptUrls, `${route.name} script`);
  const legacyJsBytes = uniqueAssetBytes(legacyUrls, `${route.name} legacy script`);
  const cssBytes = uniqueAssetBytes(styleUrls, `${route.name} stylesheet`);
  const htmlBytes = gzipSync(html, { level: 9 }).byteLength;
  const criticalRequests =
    1 + new Set(scriptUrls).size + new Set(styleUrls).size + imagePreloadTags.length;

  const h1Count = (html.match(/<h1\b/gi) ?? []).length;
  if (h1Count !== 1) fail(`${route.name}: expected exactly one H1, found ${h1Count}`);

  const images = [...html.matchAll(/<img\b[^>]*>/gi)].map((match) => match[0]);
  const missingDimensions = images.filter(
    (tag) => !attribute(tag, 'width') || !attribute(tag, 'height'),
  );
  if (missingDimensions.length > 0) {
    fail(
      `${route.name}: ${missingDimensions.length}/${images.length} images lack intrinsic width and height`,
    );
  }

  console.log(
    `${route.name.padEnd(12)} HTML ${formatBytes(htmlBytes)}, modern JS ${formatBytes(jsBytes)}, ` +
      `CSS ${formatBytes(cssBytes)}, ${criticalRequests} critical requests` +
      (legacyJsBytes ? ` (${formatBytes(legacyJsBytes)} legacy noModule JS excluded)` : ''),
  );
  assertAtMost(`${route.name} HTML gzip`, htmlBytes, route.limits.html);
  assertAtMost(`${route.name} modern JS gzip`, jsBytes, route.limits.js);
  assertAtMost(`${route.name} CSS gzip`, cssBytes, route.limits.css);
  if (criticalRequests > route.limits.requests) {
    fail(`${route.name} critical requests: ${criticalRequests} exceeds ${route.limits.requests}`);
  }

  if (route.imagePreloads) {
    let preloadBytes = 0;
    for (const tag of imagePreloadTags) {
      const candidates = [attribute(tag, 'href')];
      const srcSet = attribute(tag, 'imagesrcset');
      if (srcSet) {
        candidates.push(
          ...srcSet.split(',').map((candidate) => candidate.trim().split(/\s+/, 1)[0]),
        );
      }
      const sizes = candidates
        .filter(Boolean)
        .map((url) => requiredOutputAsset(url, `${route.name} image preload`))
        .filter(Boolean)
        .map((file) => statSync(file).size);
      preloadBytes += sizes.length > 0 ? Math.max(...sizes) : 0;
    }
    console.log(
      `  image preloads: ${imagePreloadTags.length}, up to ${formatBytes(
        preloadBytes,
      )} transferred`,
    );
    if (imagePreloadTags.length > route.imagePreloads.count) {
      fail(
        `${route.name} image preloads: ${imagePreloadTags.length} exceeds ${route.imagePreloads.count}`,
      );
    }
    assertAtMost(`${route.name} image preload bytes`, preloadBytes, route.imagePreloads.bytes);
  }
}

function analyzeQuickStartFlowchart() {
  const guidePath = 'docs/getting-started/quick-start/';
  const fallbackPath = 'demo/quick-start/';
  const anchor = 'the-run-as-a-flowchart';
  const routes = [
    { path: guidePath, href: fallbackPath },
    { path: fallbackPath, href: `${guidePath}#${anchor}` },
  ];
  for (const route of routes) {
    const file = requiredOutputAsset(`${route.path}index.html`, 'Quick Start');
    if (!file) continue;
    const html = readFileSync(file, 'utf8');
    const links = [...html.matchAll(/<a\b[^>]*>/gi)].map(([tag]) => attribute(tag, 'href'));
    if (!links.some((url) => url?.endsWith(`/${route.href}`))) {
      fail(`Quick Start: missing link from ${route.path} to ${route.href}`);
    }
    if (route.path === guidePath && !html.includes(`id="${anchor}"`)) {
      fail('Quick Start: missing flowchart anchor');
    }
    if (route.path === fallbackPath && !html.includes('The interactive viewer is unavailable')) {
      fail('Quick Start: missing static fallback explanation');
    }
    const diagramImages = [...html.matchAll(/<img\b[^>]*>/gi)]
      .map(([tag]) => tag)
      .filter((tag) => attribute(tag, 'src')?.includes('/assets/quick-start-flowchart-'));
    if (diagramImages.length !== 2 || diagramImages.some((tag) =>
      !attribute(tag, 'alt') || !attribute(tag, 'width') || !attribute(tag, 'height'),
    )) {
      fail(`Quick Start: ${route.path} needs both static diagrams with alt text and dimensions`);
    }
    if (html.includes(`/${fallbackPath}assets/`)) {
      fail(`Quick Start: ${route.path} eagerly references the separate viewer assets`);
    }
  }
  const figures = ['light', 'dark'].map((theme) => `/assets/quick-start-flowchart-${theme}.svg`);
  const bytes = uniqueAssetBytes(figures, 'Quick Start diagram');
  console.log(`Quick Start diagrams ${formatBytes(bytes)} gzip across ${figures.length} theme assets`);
  assertAtMost('Quick Start diagrams gzip', bytes, 15_000);
}

function analyzeSkillGraphFigures() {
  const fallbackPath = 'demo/quick-start/';
  const manifest = JSON.parse(
    readFileSync(new URL('../../docs-demo/package.json', import.meta.url)),
  );
  const appVersion = manifest.dependencies.agentfootprint;
  const fallbackFile = requiredOutputAsset(`${fallbackPath}index.html`, 'skill graph fallback');
  if (!fallbackFile) return;
  const fallback = readFileSync(fallbackFile, 'utf8');
  if (!fallback.includes('The interactive viewer is unavailable on this deployment.')) {
    fail('skill graphs: missing static fallback explanation');
  }

  const views = [
    { slug: 'skill-graph-quickstart', anchor: 'you-can-see-it' },
    { slug: 'skills-explained', anchor: 'routing-between-skills--the-skill-graph' },
  ];
  const figureUrls = [];
  for (const { slug, anchor } of views) {
    const guidePath = `docs/build/${slug}/`;
    const guideFile = requiredOutputAsset(`${guidePath}index.html`, slug);
    if (!guideFile) continue;
    const link = `${fallbackPath}?view=${slug}&agentfootprint=${appVersion}#${slug}`;
    const guide = readFileSync(guideFile, 'utf8');
    const figures = ['light', 'dark'].map((theme) => `/assets/${slug}-${theme}.svg`);
    figureUrls.push(...figures);
    const images = [...guide.matchAll(/<img\b[^>]*>/gi)].map(([tag]) => tag);
    for (const figure of figures) {
      const image = images.find((tag) => attribute(tag, 'src')?.endsWith(figure));
      if (
        !image ||
        !attribute(image, 'alt') ||
        !attribute(image, 'width') ||
        !attribute(image, 'height')
      ) {
        fail(`${slug}: ${guidePath} needs ${figure} with alt text and dimensions`);
      }
    }

    const pages = [
      { html: guide, path: guidePath, section: anchor, link },
      { html: fallback, path: fallbackPath, section: slug, link: `${guidePath}#${anchor}` },
    ];
    for (const page of pages) {
      if (!page.html.includes(`id="${page.section}"`)) {
        fail(`${slug}: missing anchor #${page.section} in ${page.path}`);
      }
      if (!hasLocalLink(page.html, page.link)) {
        fail(`${slug}: missing link from ${page.path} to ${page.link}`);
      }
      if (hasEagerDemoAssets(page.html, fallbackPath)) {
        fail(`${slug}: ${page.path} eagerly references the separate viewer assets`);
      }
    }
  }
  const bytes = uniqueAssetBytes(figureUrls, 'Skill graph diagram');
  console.log(
    `Skill graph diagrams ${formatBytes(bytes)} gzip across ${figureUrls.length} theme assets`,
  );
}

function analyzeDynamicReact() {
  const guidePath = 'docs/build/dynamic-react/';
  const fallbackPath = 'demo/quick-start/';
  const guideFile = requiredOutputAsset(`${guidePath}index.html`, 'Dynamic ReAct guide');
  const fallbackFile = requiredOutputAsset(`${fallbackPath}index.html`, 'Dynamic ReAct fallback');
  if (!guideFile || !fallbackFile) return;
  const guide = readFileSync(guideFile, 'utf8');
  const fallback = readFileSync(fallbackFile, 'utf8');
  const manifest = JSON.parse(
    readFileSync(new URL('../../docs-demo/package.json', import.meta.url)),
  );
  const recorded = JSON.parse(
    readFileSync(new URL('../lib/dynamic-react-figure.json', import.meta.url)),
  );
  const appVersion = manifest.dependencies.agentfootprint;
  const views = [
    { view: 'dynamic-react', anchor: 'try-it-live' },
    { view: 'dynamic-react-subflows', anchor: 'how-every-iteration-actually-works' },
  ];
  for (const { view, anchor } of views) {
    const query = new URLSearchParams({ view, agentfootprint: appVersion });
    if (
      !guide.includes(`id="${anchor}"`) ||
      !hasLocalLink(guide, `${fallbackPath}?${query}#${view}`)
    ) {
      fail(`Dynamic ReAct: missing #${anchor} or its versioned ${view} launch link`);
    }
    const section = staticFallbackSection(fallback, view);
    if (
      !section?.includes('The interactive viewer is unavailable') ||
      !hasLocalLink(section, `${guidePath}#${anchor}`)
    ) {
      fail(`Dynamic ReAct: missing static #${view} fallback text or return link`);
    }
  }
  if (hasEagerDemoAssets(guide, fallbackPath) || hasEagerDemoAssets(fallback, fallbackPath)) {
    fail('Dynamic ReAct: guide or fallback HTML eagerly references the separate viewer assets');
  }
  const images = [...guide.matchAll(/<img\b[^>]*>/gi)].map(([tag]) => tag);
  const figures = ['light', 'dark'].map((theme) => `/assets/dynamic-react-context-${theme}.svg`);
  for (const figure of figures) {
    const image = images.find((tag) => attribute(tag, 'src')?.endsWith(figure));
    if (
      !image || !attribute(image, 'alt') ||
      attribute(image, 'width') !== String(recorded.figure.width) ||
      attribute(image, 'height') !== String(recorded.figure.height)
    ) {
      fail(`Dynamic ReAct: ${guidePath} needs ${figure} with alt text and recorded dimensions`);
    }
  }
  const captions = [...guide.matchAll(/<figcaption\b[^>]*>[\s\S]*?<\/figcaption>/gi)];
  const recordedCaptions = captions.filter(([caption]) =>
    caption.includes(`/commit/${recorded.commit}`) &&
    recorded.cohort.every((member) => caption.includes(member)),
  );
  if (recordedCaptions.length !== 2) {
    fail('Dynamic ReAct: both recordings must show their recorded commit and cohort');
  }
  if (!guide.includes(recorded.recording.result)) {
    fail('Dynamic ReAct: missing the final mock answer in the guide');
  }
  const bytes = uniqueAssetBytes(figures, 'Dynamic ReAct diagram');
  console.log(`Dynamic ReAct diagrams ${formatBytes(bytes)} gzip across ${figures.length} theme assets`);
}

function analyzeReplayArtifacts(guide) {
  for (const anchor of [
    'step-2a--render-it-in-why-lens-the-agent-view',
    'step-2b--render-it-in-flow-lens-the-pipeline-view',
  ]) {
    if (!guide.includes(`id="${anchor}"`)) fail(`Offline replay: missing the #${anchor} anchor`);
  }
  const figureRecord = JSON.parse(
    readFileSync(new URL('../lib/offline-replay-figure.json', import.meta.url)),
  );
  const { figure, meta, commit, cohort, traceSha256 } = figureRecord;
  const figures = ['light', 'dark'].map((theme) => `/assets/${figure.asset}-${theme}.svg`);
  const images = [...guide.matchAll(/<img\b[^>]*>/gi)].map(([tag]) => tag);
  for (const file of figures) {
    const image = images.find((tag) => attribute(tag, 'src')?.endsWith(file));
    if (
      !image || !attribute(image, 'alt') ||
      attribute(image, 'width') !== String(figure.width) ||
      attribute(image, 'height') !== String(figure.height)
    ) {
      fail(`Offline replay: ${file} needs alt text and recorded dimensions`);
    }
  }
  const captions = [...guide.matchAll(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/gi)];
  if (!captions.some(([, caption]) => {
    // React may insert empty comments between adjacent text nodes.
    const recording = caption.match(
      /^Rebuilt from a saved Trace with (?:<!-- -->)?(\d+)(?:<!-- -->)? events and <code>([^<]+)<\/code> redaction\. /,
    );
    if (!recording || recording[1] !== String(meta.events) || recording[2] !== meta.redaction) {
      return false;
    }
    const source = caption.slice(recording[0].length).match(
      /^The mock run used (?:<!-- -->)?([^<]+?)(?:<!-- -->)? from AgentFootprint commit(?:<!-- -->)? (<a\b[^>]*>)<code>([^<]+)<\/code><\/a>\.$/,
    );
    return source && source[1] === cohort.join(', ') && source[3] === commit.slice(0, 12) &&
      attribute(source[2], 'href')?.endsWith(`/commit/${commit}`);
  })) {
    fail('Offline replay: missing the figure caption with saved event count, redaction, commit and cohort');
  }

  const traceUrl = '/assets/offline-replay-trace.json';
  const downloadLink = [...guide.matchAll(/<a\b[^>]*>/gi)].some(([tag]) => {
    const href = attribute(tag, 'href');
    return /\sdownload(?=[\s=>])/i.test(tag) &&
      href?.startsWith('/') && !href.startsWith('//') && href.endsWith(traceUrl);
  });
  if (!downloadLink) {
    fail('Offline replay: missing the local Trace download');
  }
  const traceFile = requiredOutputAsset(traceUrl, 'Offline replay Trace');
  if (traceFile) {
    const bytes = readFileSync(traceFile);
    if (createHash('sha256').update(bytes).digest('hex') !== traceSha256) {
      fail('Offline replay: the exported Trace differs from the recorded artifact');
    }
    const trace = JSON.parse(bytes.toString('utf8'));
    if (trace.redaction !== 'pii' || trace.events?.length !== meta.events || !trace.structure) {
      fail('Offline replay: Trace is missing the redacted events or chart structure');
    }
    console.log(`Offline replay Trace ${formatBytes(gzipFile(traceFile))} gzip`);
  }
  const bytes = uniqueAssetBytes(figures, 'Offline replay diagram');
  console.log(`Offline replay diagrams ${formatBytes(bytes)} gzip across ${figures.length} theme assets`);

  const rawFile = requiredOutputAsset('llms.mdx/docs/debug/offline-replay', 'Offline replay Markdown');
  if (rawFile) {
    const raw = readFileSync(rawFile, 'utf8');
    const snippets = [...raw.matchAll(/^```tsx[^\S\r\n]*\r?\n([\s\S]*?)^```[^\S\r\n]*$/gm)];
    for (const markers of [
      ['observeRecording(recording)', '<Lens '],
      ['<ExplainableShell', 'structureGraphFromSpec(recording.structure)', 'overlayFromSnapshot(recording.snapshot)'],
      ['<Replay trace={trace}', 'ReplayProps'],
    ]) {
      if (!snippets.some(([, code]) => markers.every((marker) => code.includes(marker)))) {
        fail(`Offline replay: machine-readable guide is missing the ${markers[0]} code sample`);
      }
    }
  }
}

function analyzeReplayDemos() {
  const fallbackPath = 'demo/quick-start/';
  const fallbackFile = requiredOutputAsset(`${fallbackPath}index.html`, 'Replay demo fallback');
  if (!fallbackFile) return;
  const fallback = readFileSync(fallbackFile, 'utf8');
  const manifest = JSON.parse(
    readFileSync(new URL('../../docs-demo/package.json', import.meta.url)),
  );
  const views = [
    {
      view: 'offline-replay',
      guide: 'docs/debug/offline-replay/',
      anchor: 'replay-trace--the-chart-only-subset',
    },
    { view: 'how-to-build-lens', guide: 'how-to-build/', anchor: 'debug' },
  ];
  for (const { view, guide, anchor } of views) {
    const guideFile = requiredOutputAsset(`${guide}index.html`, view);
    if (!guideFile) continue;
    const html = readFileSync(guideFile, 'utf8');
    const query = new URLSearchParams({ view, agentfootprint: manifest.dependencies.agentfootprint });
    if (!html.includes(`id="${anchor}"`) || !hasLocalLink(html, `${fallbackPath}?${query}#${view}`)) {
      fail(`${view}: missing the #${anchor} anchor or its versioned launch link`);
    }
    const section = staticFallbackSection(fallback, view);
    if (!section?.includes('The interactive viewer is unavailable') || !hasLocalLink(section, `${guide}#${anchor}`)) {
      fail(`${view}: missing static fallback text or return link`);
    }
    if (hasEagerDemoAssets(html, fallbackPath) || hasEagerDemoAssets(fallback, fallbackPath)) {
      fail(`${view}: guide or fallback HTML eagerly references the separate viewer assets`);
    }
    if (view === 'offline-replay') {
      analyzeReplayArtifacts(html);
    } else if (![...html.matchAll(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi)].some(([code]) =>
      code.includes('lensRecorder()') && code.includes('Hello!') && code.includes('Hi!'),
    )) {
      fail('How to Build: missing the Hello Lens code sample');
    }
  }
}

function analyzeContextWalkthrough() {
  const guidePath = 'context-engineering/';
  const fallbackPath = 'demo/quick-start/';
  const view = 'context-walkthrough';
  const guideFile = requiredOutputAsset(`${guidePath}index.html`, 'Context Engineering');
  const fallbackFile = requiredOutputAsset(`${fallbackPath}index.html`, 'Context walkthrough fallback');
  if (!guideFile || !fallbackFile) return;
  const guide = readFileSync(guideFile, 'utf8');
  const fallback = readFileSync(fallbackFile, 'utf8');
  const manifest = JSON.parse(
    readFileSync(new URL('../../docs-demo/package.json', import.meta.url)),
  );
  const recorded = JSON.parse(
    readFileSync(new URL('../lib/context-walkthrough-figure.json', import.meta.url)),
  );
  // Bind each exported claim to its stop independently of the generated excerpts.
  const answerSteps = {
    question: ['Run start', 'Start with the question.', [], ['is empty']],
    selection: ['Route 1', 'The model requests scoped summaries.',
      ['userMessage', 'llmLatestToolCalls'], ['mock model requests node_summaries']],
    reference: ['Tool call 1', 'The tool returns the source and rows.',
      ['lastToolResult'], ['nodes@v1 source metadata', 'all four rows']],
    prepare: ['Iteration 2', 'The next iteration carries the tool result.',
      ['iteration', 'lastToolResult'], ['carries forward', 'all four rows']],
    model: ['Route 2', 'The mock model proposes a finding.',
      ['llmLatestContent'], ['mock provider supplies a structured finding']],
    finding: ['Answer 1', 'The proposed finding passes three checks.',
      ['answerValidation'],
      ['source reference matches', 'maximum appears in a retained row', 'selection revision matches']],
    answer: ['Run end', 'The run ends with the checked finding.',
      ['finalContent'], ['structured finding proposed at Route 2']],
  };
  const stories = {
    answer: Object.keys(answerSteps),
    conflict: ['same-claim', 'conflict', 'pause', 'repair', 'check-output', 'checked-answer'],
  };
  const version = manifest.dependencies.agentfootprint;
  if (recorded.agentFootprintVersion !== version ||
    Object.keys(recorded.steps).length !== stories.answer.length) {
    fail('Context Engineering: outdated cohort version or incomplete recorded steps');
  }
  for (const anchor of ['cx-layers-title', 'cx-boundary-title', 'context-answer-story', 'context-conflict-story']) {
    if (!guide.includes(`id="${anchor}"`)) fail(`Context Engineering: missing #${anchor}`);
  }
  const answerHeader = guide.match(/<h2 id="context-answer-story-title">Build an answer<\/h2>([\s\S]*?)<\/header>/i)?.[1] ?? '';
  if (!answerHeader.includes('production design in which a backend ranks the rows and a host renders the answer') ||
    !answerHeader.includes('In the saved mock run, the tool returns all four rows and the mock model supplies the two-node finding')) {
    fail('Context Engineering: the answer story must identify the production design and the saved mock run');
  }
  const source = /<p class="cx-source">Recorded with (?:<!-- -->)?([^<]+?)(?:<!-- -->)? from AgentFootprint commit(?:<!-- -->)? (<a\b[^>]*>)<code>([^<]+)<\/code><\/a>\.<\/p>/i.exec(answerHeader);
  if (!source || source[1] !== recorded.cohort.join(', ') ||
    source[3] !== recorded.commit.slice(0, 12) ||
    !attribute(source[2], 'href')?.endsWith(`/commit/${recorded.commit}`)) {
    fail('Context Engineering: missing visible recorded cohort or commit link');
  }
  const listItems = new Map([...guide.matchAll(/(<li\b[^>]*>)([\s\S]*?)<\/li>/gi)]
    .map(([, tag, body]) => [attribute(tag, 'id'), body]));
  const answerAnchors = [...listItems.keys()].filter((id) => id?.startsWith('context-answer-'));
  if (answerAnchors.join(' ') !== stories.answer.map((id) => `context-answer-${id}`).join(' ')) {
    fail('Context Engineering: the answer steps must appear in recorded order');
  }
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' };
  let previousStop = -1;
  for (const [story, ids] of Object.entries(stories)) {
    for (const step of ids) {
      const anchor = `context-${story}-${step}`;
      const item = listItems.get(anchor);
      const summary = story === 'answer' ? 'Recorded context excerpt' : 'Illustrative context JSON';
      const code = item?.match(/<pre\b[^>]*><code>([\s\S]*?)<\/code><\/pre>/i)?.[1];
      if (!item?.includes('class="cx-visual"') || !item.includes('cx-scene') ||
        !item.includes(`<summary>${summary}</summary>`) || !code ||
        !guide.includes(`href="#${anchor}"`)) {
        fail(`Context Engineering: #${anchor} needs navigation, an illustration and its context`);
        continue;
      }
      if (story === 'answer') {
        const excerpt = recorded.steps[step];
        const [label, title, keys, claims] = answerSteps[step];
        const description = item.match(/<p class="cx-description">([\s\S]*?)<\/p>/i)?.[1];
        if (!item.includes(`<h3 id="${anchor}-title">${title}</h3>`) ||
          !claims.every((claim) => description?.includes(claim)) ||
          !item.includes('<figcaption class="cx-caption">Illustrative production design</figcaption>')) {
          fail(`Context Engineering: #${anchor} needs the ${label} claim and an illustration marked as production design`);
        }
        if (excerpt?.label !== label || !Number.isInteger(excerpt.index) || excerpt.index <= previousStop ||
          JSON.stringify(Object.keys(excerpt.values ?? {}).sort()) !== JSON.stringify([...keys].sort()) ||
          !item.includes(`<p>Stop ${excerpt.index + 1} · ${label}</p>`)) {
          fail(`Context Engineering: #${anchor} needs the chronological ${label} stop and its recorded fields`);
        }
        previousStop = excerpt?.index ?? previousStop;
        const query = new URLSearchParams({ view, agentfootprint: version, step });
        const expected = excerpt && JSON.stringify(excerpt.values, null, 2)
          .replace(/[&<>"']/g, (character) => entities[character]);
        if (!hasLocalLink(item, `${fallbackPath}?${query}#${view}`) || !expected || code !== expected) {
          fail(`Context Engineering: #${anchor} needs the recorded values and versioned inspector link`);
        }
      }
    }
  }
  const section = staticFallbackSection(fallback, view);
  if (!section?.includes('The interactive viewer is unavailable') ||
    !hasLocalLink(section, `${guidePath}#context-answer-story`)) {
    fail('Context Engineering: missing static fallback text or return link');
  }
  if (hasEagerDemoAssets(guide, fallbackPath) || hasEagerDemoAssets(fallback, fallbackPath)) {
    fail('Context Engineering: lesson or fallback eagerly references the separate viewer assets');
  }
}

function countSearchRecords(index) {
  if (Array.isArray(index)) return index.length;
  if (Array.isArray(index?.internalDocumentIDStore?.internalIdToId)) {
    return index.internalDocumentIDStore.internalIdToId.length;
  }
  if (Number.isInteger(index?.docs?.count)) return index.docs.count;
  if (index?.docs?.docs && typeof index.docs.docs === 'object')
    return Object.keys(index.docs.docs).length;
  return undefined;
}

function analyzeSearch() {
  const file = path.join(outputRoot, 'static.json');
  if (!existsSync(file)) {
    fail('search: missing static.json');
    return;
  }
  const raw = readFileSync(file);
  const gzip = gzipSync(raw, { level: 9 }).byteLength;
  const index = JSON.parse(raw);
  const records = countSearchRecords(index);
  const documentCount = Number.isInteger(index?.docs?.count) ? index.docs.count : undefined;
  console.log(
    `search       ${formatBytes(raw.byteLength)} raw, ${formatBytes(gzip)} gzip, ` +
      `${records === undefined ? 'unknown' : records.toLocaleString()} records`,
  );
  assertAtMost('search raw', raw.byteLength, SEARCH_LIMITS.raw);
  assertAtMost('search gzip', gzip, SEARCH_LIMITS.gzip);
  if (records === undefined || records < 1) {
    fail('search records: unrecognized or empty search-index shape');
  } else if (records > SEARCH_LIMITS.records) {
    fail(
      `search records: ${records.toLocaleString()} exceeds ${SEARCH_LIMITS.records.toLocaleString()}`,
    );
  }
  const internalCount = index?.internalDocumentIDStore?.internalIdToId?.length;
  if (
    Number.isInteger(internalCount) &&
    documentCount !== undefined &&
    internalCount !== documentCount
  ) {
    fail(`search records disagree: id store has ${internalCount}, docs store has ${documentCount}`);
  }
}

function walk(directory, files = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(file, files);
    else if (entry.isFile()) files.push(file);
  }
  return files;
}

function analyzeOutput() {
  const files = walk(outputRoot);
  const totalBytes = files.reduce((sum, file) => sum + statSync(file).size, 0);
  let duplicateRscBytes = 0;
  let duplicatePairs = 0;

  for (const fullFile of files) {
    if (path.basename(fullFile) !== 'index.txt') continue;
    const sibling = path.join(path.dirname(fullFile), '__next._full.txt');
    if (!existsSync(sibling)) continue;
    const left = readFileSync(fullFile);
    const right = readFileSync(sibling);
    if (left.equals(right)) {
      duplicatePairs += 1;
      duplicateRscBytes += Math.min(left.byteLength, right.byteLength);
    }
  }

  console.log(
    `export       ${formatBytes(totalBytes)} across ${files.length.toLocaleString()} files`,
  );
  console.log(
    `  duplicate sibling RSC payloads: ${duplicatePairs} pairs, ${formatBytes(duplicateRscBytes)}`,
  );
  assertAtMost('export bytes', totalBytes, OUTPUT_LIMITS.bytes);
  if (files.length > OUTPUT_LIMITS.files)
    fail(
      `export files: ${files.length.toLocaleString()} exceeds ${OUTPUT_LIMITS.files.toLocaleString()}`,
    );
  assertAtMost('duplicate sibling RSC bytes', duplicateRscBytes, OUTPUT_LIMITS.duplicateRscBytes);
}

if (!existsSync(outputRoot)) {
  console.error(`Static export not found: ${outputRoot}`);
  process.exit(1);
}

console.log(`Checking static-site budgets in ${outputRoot}`);
for (const route of ROUTES) analyzeRoute(route);
analyzeQuickStartFlowchart();
analyzeSkillGraphFigures();
analyzeDynamicReact();
analyzeReplayDemos();
analyzeContextWalkthrough();
analyzeSearch();
analyzeOutput();

if (failures.length > 0) {
  console.error(
    `\nSite budget failed with ${failures.length} issue${failures.length === 1 ? '' : 's'}.`,
  );
  process.exit(1);
}

console.log('\nSite budget passed.');
