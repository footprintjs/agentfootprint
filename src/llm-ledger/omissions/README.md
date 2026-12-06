**Fold** — assesses whether the delivered answer discloses the limits of its cited reads.

The host delivery chart asks this module to count missing disclosures on the
matched submit. It uses the admitted citation links, the shared interval sweep
and only the disclosures the host attests were delivered. It records a decision
and counts without copying source data or replacing claim-level checks.

An internal session must opt in with both `disclosedGaps: true` and
`coverageOmissions: true`. For a matching delivery, the host may attach
`coverage: { submit, standing, disclosures }`. Draw each disclosure’s
`note`, `kind` and `receipts` from the answer that actually rendered. Bind
a typed note only when the answer expressed its entire extent. Withhold the
binding for a shorter rendering; a separate admitted note can represent it.

A missing attestation leaves coverage unassessed. A stale submit sequence
refuses the input even when two drafts had identical bytes. A mismatched
digest keeps the normal delivery comparison and contributes no assessment.
The answer assessment counts omissions and unassessed parts independently
of claim-level values. A clean assessment does not verify an answer.

The limits asked about are the ones on the agent's read, as the host typed
them: `limit.hit` (`row-limit`), `nothingFound` (`nothing-found`) and a cited
window the reads do not cover (`window-gap`). A receipt's `cut` is not one: it
counts what the ledger itself did not keep past its token and byte caps, while
the agent read the whole text. The ledger's own cap never asks the answer for
a disclosure. A `cut` disclosure is still accepted and answers no question.
A bound disclosure counts once its citations are admitted (`cited@1` passes);
its typed kind, receipts and window are what the questions match. Whether the
values in its text trace is the value law's verdict on that note, reported
with the claims, not a condition of coverage.
The opt-in `time-window@3` follows the same rule; the older `time-window@2`,
kept for saved sessions, still marks a sure note citing a cut receipt
`unreachable`.
