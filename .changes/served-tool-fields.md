---
type: added
---
**Check answer fields against the tool message sent to the answering provider.**
Choose `projection: 'served'` in `toolFieldVerification`. An optional trusted
`target` checks the effective argument, original returned identity and proposed
answer separately. Missing evidence stays unverified. The helper still observes
by default and honors an enforcing base policy. New validation reports label
served, host and parent readings. Existing host comparisons keep their behavior.
