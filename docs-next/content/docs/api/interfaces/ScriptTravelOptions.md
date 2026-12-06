---
title: ScriptTravelOptions
---

# Interface: ScriptTravelOptions

Defined in: [src/core/agent/scripts/types.ts:89](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L89)

`.scriptTravelsWithTheAnswer()` options.

## Properties

### heading?

> `readonly` `optional` **heading?**: `string`

Defined in: [src/core/agent/scripts/types.ts:91](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L91)

A static heading, up to 64 UTF-16 code units, displayed as inert plain text.

***

### maxBytes?

> `readonly` `optional` **maxBytes?**: `number`

Defined in: [src/core/agent/scripts/types.ts:108](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L108)

UTF-8 bytes of each program shown (default 4,000). A longer program is
cut at a code-point boundary and says it is incomplete.

***

### nameCall?

> `readonly` `optional` **nameCall?**: `boolean`

Defined in: [src/core/agent/scripts/types.ts:97](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L97)

`false` leaves the tool's name and the call id out of each label line,
for a product that does not show them. The outcome words, the host's
report and every cut and omission notice stay. Default `true`.

***

### which?

> `readonly` `optional` **which?**: `"last"` \| `"all"`

Defined in: [src/core/agent/scripts/types.ts:103](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/scripts/types.ts#L103)

`'last'` (default) — the last call of the turn that reached the tool;
`'all'` — every call of the turn that reached it, at most
`MAX_ATTACHED_SCRIPTS`, the rest counted as `omitted`.
