---
type: breaking
---
**Search answers must match what the tool actually checked.** One match in the requested logs can establish presence even with a page unread. Absence and zero require a finished search covering at least the request. A positive total requires a finished search of exactly the request. Each field gets its own decision. The finder also reports requested places read, unread and uncertain under its existing two-read limit.

Migration: In `toolFieldVerification`, give every boolean and count field `from: 'reading'` for a direct value or `from: 'search'` with `asked` for a search result. For a search supply confirmed arguments or an exact list of approved place names before the run. Change `revision` with the request. Set `nothingFound: true` for an inverted boolean such as `allClear`. Tools must record their search with a coverage declaration. Without one the search comparison stays unresolved and enforcement withholds the answer. If you construct `FindingField` values, supply `readScopes` and `unreadScopes` arrays.
