---
type: fixed
---
**Keep search warnings in typed answers after a result rule replaces an empty result.** If the application returns an empty coverage wrapper with `checked: 'declared'`, the answer names additional sources the application says it did not check or cannot cover. The original search still decides what the answer can confirm. The replacement's record-only item labels stay out of the model message.

Names use the existing display limit for search gaps. A tighter redaction policy on resume can hide the new notice. When the checkpoint cannot fit the names, the answer gives a general warning if there is room for it. The native evidence takes priority even over that warning. Configured answer size limits still apply.
