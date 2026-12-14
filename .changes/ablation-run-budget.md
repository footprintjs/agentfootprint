---
type: added
---
**Preview and limit ablation runs.** `planAblationRuns` reports fixed counts or adaptive upper bounds. Use `maxRuns`, `beforeRun` or an abort signal to stop before the next runner invocation. Invalid counts now fail before the baseline, including zero probe and culprit limits. Use `pairSearchTop: 0` to disable pairs. Count provider attempts and enforce billing limits at the provider boundary.
