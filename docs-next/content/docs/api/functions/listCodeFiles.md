---
title: listCodeFiles
---

# Function: listCodeFiles()

> **listCodeFiles**(`session`, `options`): `Promise`\<[`CodeListFilesResult`](/docs/api/type-aliases/CodeListFilesResult)\>

Defined in: [src/provider-contract/types/code.ts:517](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/code.ts#L517)

List names from an existing session. A session without the capability reports
`unsupported`. Results are bounded by `maxEntries` and the 16 KiB UTF-8 JSON
array budget. An incomplete prefix or an unknown completeness flag reports
`truncated: true`. An unusable files field or an invalid admitted name rejects.

## Parameters

### session

[`CodeSession`](/docs/api/interfaces/CodeSession)

### options

[`CodeListFilesOptions`](/docs/api/interfaces/CodeListFilesOptions)

## Returns

`Promise`\<[`CodeListFilesResult`](/docs/api/type-aliases/CodeListFilesResult)\>
