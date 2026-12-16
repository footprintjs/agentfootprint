---
type: added
---
**Inspect a complete ReAct pass.** The experimental `dynamic-whole-pass` mode records a separate native visit for each model call and its route, including any associated tool or correction. It preserves the previous slot declarations between visits. The default stays `dynamic`. Grouped runs can require more storage.

**Keep model usage scoped to the recorded Agent.** `questionUsage` counts the Agent's own grouped and whole-pass calls. A composition root now reports one unavailable leg because sibling Agents can reuse the same run ID and epoch.

**Read one saved pass at a time.** `openSavedPassIndex` lists direct visits in a recording filed in parts. A selected visit uses its exact child, requires current permission and returns an explicitly partial model input view with the available receipt.

**Explain an oversized saved answer from an earlier recording in parts.**
Hosts can enable `answerAccounts.archivedParts` to check a bounded base with
all tickets present. A resumed tool must match its recorded proposal, reply
and occurrence. Large indexed backward walks can now show the first complete
links that fit the answer limit, with explicit gaps. Producers can use
`inspectInputsOf` to locate reads with no earlier recorded write.

**Check an approved effect after a restart.** A SQLite standing host can opt into a private history check for an exact completed run, stage and whole recording. The host must still authorize both reads and the service must confirm the accepted receipt. The response contains only the run, stage and acceptance status.

**Inspect model attempts and stage decisions.** Attach `decisionRecorder` to keep a bounded record of delivered decisions, including the count omitted by that recorder. Enable `recordGatewayAttempts` to follow actual Invoke Model Gateway sends through completion, error, cancellation or timeout. The provider continues to own retry policy.

**Trace a retry to the exact failed call.** Hosts can identify the original dispatch at tool entry. Assessment now recognizes a linked success while preserving unrelated failures. Parallel, Conditional and Loop can opt into group coverage. A saved argument check can point back to the served history entry when both scopes are authorized.
