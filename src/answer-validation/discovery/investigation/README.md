**Mixed** — review a scoped claim against authorized observations.
The Map in `types.ts` defines the review contract. The Walker in `index.ts` binds the plan and retires access to its checks.


Use the existing finder when a conclusion depends on the scope of an earlier search. Set the optional `investigation` policy on the host. Leave it out for the ordinary finder. The host remains the authority on which fact and revision a reference describes.

1. Bind opaque context references to each fact before the first asynchronous step. Check current access at each read and at release.
2. A missing observation may lead to a distinguishing test on one already authorized recovery. The existing finder decides whether it runs.
3. Retain the private review in the current request. After a successful search, call `check` with a typed draft tied to that run. The review reads a pinned proof and can request at most one replacement. The review graph loads on first use.

```ts
const reviews = new Map<string, FindingReview>();
const report = await findEvidence(plan, {
  ...host,
  investigation: {
    bind: request => approvedContext(request),
    current: basis => stillAuthorized(basis),
    retain: review => { reviews.set(review.pin.factId, review); },
  },
});

if (report.delivery !== 'withheld') {
  const review = reviews.get(requestedFactId);
  if (review) {
    const { factId, revision, runId } = review.pin;
    const decision = await review.check({ factId, revision, runId, candidate, claim });
    // A disputed draft can revisit a role in review.basis or the saved result.
    // Only the reviewed, authorized decision.investigation belongs in a viewer.
  }
}
```

Keep the host, review, basis, pins and saved bytes internal. Store the basis beside the pin if the host needs durable attribution. A missing review supplies no authority to publish. The host must retire cached summaries on revocation and recheck access immediately before display.

The only claims here are present, absent and unknown for a specific request. Values, units and arbitrary prose need their own checks. A model citation is a declaration. Host records establish what was supplied. Establishing causal influence requires a separate controlled experiment.

The [Finding review chart](honesty/README.md) runs Declaration, Observation and Verdict as separate FootPrintJS subflows for each admitted draft.

The budget deadline is an absolute timestamp in milliseconds. It covers the search, the time spent drafting, both review attempts and their final permission checks. At the deadline the review expires. Allow time for a possible replacement when setting the deadline. A later clock change cannot reactivate a review that has observed expiry. Use the [finding review record](honesty/README.md#retaining-an-authorized-review) to distinguish a deadline from denied access or an exhausted replacement.
