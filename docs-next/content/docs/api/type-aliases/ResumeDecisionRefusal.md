---
title: ResumeDecisionRefusal
---

# Type Alias: ResumeDecisionRefusal

> **ResumeDecisionRefusal** = `"no-request"` \| `"request-not-recorded"` \| `"other-request"` \| `"call-changed"` \| `"chain-changed"` \| `"already-answered"` \| `"ledger-changed"` \| `"closed-by-host"` \| `"view-changed"`

Defined in: [src/core/pause.ts:415](https://github.com/footprintjs/agentfootprint/blob/main/src/core/pause.ts#L415)

Why a decision could not answer the request a run is paused on — the
[ResumeDecisionError](/docs/api/classes/ResumeDecisionError) `reason`:

  - `'no-request'` — the decision names no request (`requestId` missing):
    one built by an older release, or by hand.
  - `'request-not-recorded'` — the PAUSE recorded no request to answer: a
    checkpoint written before requests were named, or one whose record was
    removed.
  - `'other-request'` — the decision names a different request: another
    conversation's, an earlier pause of this run, a parallel sibling's.
  - `'call-changed'` — the decision names this request, but the paused call
    is no longer the one the person was asked about (the checkpoint's tool,
    arguments, call id, served party, or — for an ask — the middleware
    position or the rules recorded after it changed).
  - `'chain-changed'` — an ask only: the decision names this request and
    the checkpoint is intact, but the agent resuming it would continue the
    middleware chain under other rules than the ones the person was asked
    under — the link that asked, or a link after it, was removed, added,
    renamed or moved (a redeploy). An approval holds for the rules it was
    given under, so a rule it was given under is never skipped.
  - `'already-answered'` — a resume already used a decision for this
    request, approved or declined. Whether that resume finished — and so
    whether the call ran — is not known to the one refused. Also a pause
    that asks for no decision but still runs a call once answered: a
    missing detail (`gate: 'input'`) or a sign-in (`gate: 'credential'`)
    that an earlier resume of the same saved pause already used.
  - `'ledger-changed'` — the decision names this request and the call is
    intact, but the agent resuming it spends decisions in another ledger
    than the one the request was asked under, while that one can prove
    whether the call ran (a shared ledger with a `storeId`, or this
    process's own default) — a redeploy or a ledger migration. Spent
    elsewhere, the call could run where that ledger never saw it; the
    person is asked again instead.
  - `'closed-by-host'` — a host that kept the pause closed it, because no
    answer could reach it any more, and proved its call never ran: it spent
    the request in the ledger the request was minted under, so no decision
    can run it. The call did not run, and nothing ran now.
  - `'view-changed'` — a check-in only: the decision names this request and
    the call is intact, but the resumed tool's argument view would hide
    other arguments than the request told the person were hidden
    (`CheckInRequest.hiddenArgs`, bound into the id) — a redeploy that
    changed the view. An approval covers exactly what was shown, so the
    person is asked again. The message names the difference by argument
    name, never by value. Raised inside execution, still before the tool:
    the view lives in the tool, not in the checkpoint.
