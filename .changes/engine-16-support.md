---
type: changed
---
**Use AgentFootprint with FootPrintJS 16.** FootPrintJS 14.11 and 15 stay supported. The packaged agent records a mock run in both CommonJS and ESM with FootPrintJS 14.11.0, 15.0.0, 15.2.0 and 16.0.0. If your own flowcharts run beside an agent, read the FootPrintJS 16 changelog first: for example, a run now fails when a subflow's `outputMapper` throws, where it used to go on without the result.

**Correction to the 22.1.2 notes.** They say that FootPrintJS 16 gives every step its own copy of what it reads from state. That change is not part of FootPrintJS 16.0.0. The fix described there works the same with every supported version.
