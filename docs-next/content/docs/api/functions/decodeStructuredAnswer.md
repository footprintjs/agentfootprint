---
title: decodeStructuredAnswer
---

# Function: decodeStructuredAnswer()

> **decodeStructuredAnswer**(`raw`, `options?`): \{ `fenced`: `boolean`; `json`: `string`; `ok`: `true`; `value`: `Json`; \} \| \{ `ok`: `false`; `reason`: `"invalid-json"` \| `"unsafe-json"`; \}

Defined in: [src/answer-validation/structured/decode.ts:18](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/structured/decode.ts#L18)

Read a single JSON answer into a detached, frozen value. The returned
`json` is compact with sorted object keys. Opt in to a single whole-answer
Markdown fence labelled json. A refusal carries no answer text.
Both raw input and compact JSON are bounded to 1 MiB, with depth at most 100.
Apply the host's field schema separately before relying on any values.

## Parameters

### raw

`string`

### options?

#### allowJsonFence?

`boolean`

## Returns

\{ `fenced`: `boolean`; `json`: `string`; `ok`: `true`; `value`: `Json`; \} \| \{ `ok`: `false`; `reason`: `"invalid-json"` \| `"unsafe-json"`; \}
