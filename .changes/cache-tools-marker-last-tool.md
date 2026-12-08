---
type: fixed
---
**The tools cache breakpoint now sits on the last stable tool, not the first; the ontology instruction is cacheable by default.**
The `tools` cache marker's position was a count of tool-contributing injections, read by the provider as an index into the request's tool list, so it landed on the FIRST tool and every tool after it was re-sent uncached on each call. The cache decision now reads the served tool list in wire order and marks the last tool of its stable prefix: tools byte-equal (name and description) to the agent's registry as built, under the base system prompt's cache policy, then tools byte-equal to an active skill's own, when that skill's policy is cacheable this iteration. It stops before the first tool that is neither, such as a tool provider's (re-listed per call), a step-bannered or re-described tool, or the framework's step tool. So a tool that may change is never inside the cached prefix.

The library's ontology instruction (`.ontology(map)`) had no cache policy, so it defaulted to `'never'`. That made the prefix uncacheable, so the conversation breakpoint was left off on every call for any agent with an ontology. Its text is fixed for the run, so it is now `cache: 'always'` by default, like the findings instruction (recorded as a default, not an app cache request).
