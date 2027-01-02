---
type: added
---
**Bring your own flowchart as memory or as a complete runner.** Use `flowchartAsMemory` to swap a named memory rule and catch missing messages before calling the model. Use `flowchartAsRunner` to pass the selected answer to other steps. `readOuterRun` reads the question, delivered answer, chart identity and configured models from a saved run when available. The library supplies `messages` on `MemoryState`. If you construct that state by hand in a test, include `messages: []` or the conversation you want to test.
