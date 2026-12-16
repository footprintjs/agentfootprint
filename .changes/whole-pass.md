---
type: added
---
**Inspect a complete ReAct pass.** The experimental `dynamic-whole-pass` mode records a separate native visit for each model call and its route, including any associated tool or correction. It preserves the previous slot declarations between visits. The default stays `dynamic`. Grouped runs can require more storage.

**Read one saved pass at a time.** `openSavedPassIndex` lists direct visits in a recording filed in parts. A selected visit uses its exact child, requires current permission and returns an explicitly partial model input view with the available receipt.
