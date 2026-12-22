---
type: fixed
---
**An agent with a sliding window no longer hashes the conversation it keeps again on every model call.** Each call records a receipt with one hash per message, and a message that did not change is meant to be hashed once per run. Once a window had started to drop old turns, the turns it kept came back as new objects, so every kept message was hashed and measured again on every call. The agent now recognises a message that says exactly what it said in the previous call and keeps using the earlier one. What is sent to the model, the receipts and the recorded state are the same as before. The same step prepares for footprintjs 16, where every step gets its own copy of what it reads from state: without it, every agent would hash its whole conversation again on every call.
