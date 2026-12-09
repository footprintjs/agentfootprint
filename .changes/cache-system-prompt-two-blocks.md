---
type: fixed
---
**The system cache breakpoint now covers only the stable start of the system prompt, not the whole prompt.**
The cache decision recorded a stable prefix of the system prompt ("system stable prefix (N entries)"), but the Anthropic and Bedrock adapters were handed one joined string and cached all of it, so a line that changes every call (a clock, the latest request, a per-run note) rewrote the stable text in front of it on every call. The decision now reads the prompt's pieces in the order they are joined and marks the last piece of its stable prefix; the request carries that prefix's length (`CacheMarker.prefixChars`), and both adapters send the system prompt as two blocks with the cache boundary between them. The model reads the same text: the two blocks concatenate to the old prompt. When the prefix cannot be found again in the request, the system marker is left off.

An agent with no base system prompt no longer records a system marker for a base prompt it does not have.
