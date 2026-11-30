# Release proposal writer

The unprivileged Release job produces one ordinary release commit. The writer checks
its graph in the current main checkout. A prior proposal joins only when Git’s clean
merge reproduces the prepared tree. A published squash can anchor its exact prior
proposal before the next version. The exact stable GitHub release, npm version\nand archive provenance, and successful publisher attempt must identify that\nsquash before rollover. Every new merge is verified with Git.

Before preparation, the exact same-version App proposal supplies its established
changelog heading date. The writer checks the same source and date again. First
proposals and different versions use the ordinary preparation date.

A same-version open proposal with a sole changelog conflict can retain an exact
notes correction. The planner requires one landed fragment amendment, verifies
the generated notes from both Git bases, and checks that other release outputs
and the consumed fragment paths agree. It puts the prepared changelog blob in
an ordinary commit on the prior proposal side. That commit travels in the same
intent and is never written by itself. Both joins must be pure tree-equal Git
merges, with current main as the replacement's first parent.

The normal preflight remains the cutoff for main and the old head's review
snapshot. The Git transaction compares only the proposal ref. A late main
change leaves an acknowledged write in place for reconciliation. A late review
stays with the old SHA. A lost push response triggers read-only ref and PR
reconciliation. Every replacement still needs its own exact-head review and CI.

The plan stage has read access only. An open proposal can be replaced only by the
release operator through an exact intent retained by the trusted main workflow.
The selector printed in the run summary identifies that run, artifact, archive digest
and intent digest. A fresh invocation verifies the original bundle and the observed
review state. Older verdicts stay on their original heads.

The write stage checks the expected old ref both at Git advertisement and at the
ordinary receive transaction. Only a push acknowledgement in the current invocation
can authorize one PR create. A retry can reconcile an exact open App PR read-only.
An orphan with uncertain creation is left in place for the release operator. The
writer leaves PR metadata edits with the release operator.

The writer runs the checked-in helper and platform tools only. Prepared artifacts
are data. CI uses local Git receive-pack and a simulated GitHub API so it cannot
write to the release branch.
