# Tested-tree observation

The isolated CI producer records the pull request merge checkout, then binds
the pinned upload action’s ID and archive digest in its own log. The same-repo
PR observer independently checks the job, archive metadata, bytes and exact
ordered Git parents. It prints its evidence in the CI summary. The Release
workflow does not consume this observation. A missing receipt or incomplete
attempt leaves an unavailable observation.

Run the offline controls with `node --test scripts/release-evidence/observe.test.mjs`.
