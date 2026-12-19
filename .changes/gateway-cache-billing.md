---
type: fixed
---
**Keep gateway cost estimates incomplete when cache writes are unknown.** OpenAI-compatible endpoints can report cached reads and still charge for writes. Both streaming and ordinary replies retain their reported counts. Only a direct default OpenAI connection with a valid cached share implies zero cache writes. This applies to new recordings. Previously saved counts are unchanged.
