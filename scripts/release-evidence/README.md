# Tested-tree observation

The isolated CI producer records the pull request merge checkout, then binds
the pinned upload action’s ID and archive digest in its own log. The same-repo
PR observer independently checks the job, archive metadata, bytes and exact
ordered Git parents. Both jobs run in a separate pull request workflow. An
upload failure or timeout can fail that workflow. Required CI and the Release
workflow do not consume the observation.

Run the offline controls with `node --test scripts/release-evidence/observe.test.mjs`.
