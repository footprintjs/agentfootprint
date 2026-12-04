---
type: fixed
---
**Bound code-session file listings from every provider.** `listCodeFiles(session, { maxEntries })` accepts 1–128 entries and limits the returned JSON array to 16 KiB of UTF-8. It marks a shortened or uncertain listing as truncated and reports unsupported when the session omits the capability. Opting in with `localCodeRunner({ listFiles: true })` gives each session a fresh working folder under the configured `cwd`. The session's initial listing excludes files already in `cwd`.
