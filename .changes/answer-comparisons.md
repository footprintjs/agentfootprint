---
type: breaking
---
**Answer labels now require evidence for every value.** A successful lookup, a type check or a match on names and numbers leaves prose and incompletely compared drafts `not-assessed`. Each comparison records what passing establishes. A complete set of comparisons can earn `consistent`. Enforced support for every value and coverage of requested facts can earn `known`. Earlier labels are retained separately on replay. A host can still offer eligible prose for human review with a warning.

Migration: Name the call, resolved artifact or application record in `comparedWith` and declare `shows` on each comparison. A check without evidence no longer earns `known`. Strict delivery withholds unsupported answers. Set `whole: true` only if you compared the entire object. A plain-text answer previously rated `consistent` becomes `not-assessed`, which makes the group incomplete. The default display is unchanged. Apps using `standingLine: { when: 'unless-consistent' }` will now see the line under most prose answers. Choose `'not-sure-or-ask'` to show only warnings and questions.
