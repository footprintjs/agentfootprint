---
title: Receipt
---

# Interface: Receipt

Defined in: [src/core/agent/receipt/receipt.ts:298](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L298)

THE RECEIPT. One per composed request, committed at the call-llm stop.

## Example

```ts
import { receiptAt } from 'agentfootprint';

// Epochs are the run's OWN iteration numbers and start at 1.
const receipt = receiptAt(agent.getSnapshot()!, 1);
receipt?.tools.withheld;        // 'wrap-up' on the out-of-budget call
receipt?.messages.count;        // how many turns went out
receipt?.params.temperature;    // the dial this turn went out on
```

## Properties

### basis

> `readonly` **basis**: `object`

Defined in: [src/core/agent/receipt/receipt.ts:404](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L404)

#### epoch

> `readonly` **epoch**: `number`

#### model

> `readonly` **model**: `string`

#### provider

> `readonly` **provider**: `string`

#### runId

> `readonly` **runId**: `string`

***

### cache

> `readonly` **cache**: `object`

Defined in: [src/core/agent/receipt/receipt.ts:332](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L332)

#### acceptedCommand?

> `readonly` `optional` **acceptedCommand?**: `number` \| `null`

Ordinal that owns the accepted response and its metered usage.
Null means a response arrived without a valid retained command link.

#### commandOverflow?

> `readonly` `optional` **commandOverflow?**: `true`

True when another command was prepared beyond the retained rows.

#### commandPreparations?

> `readonly` `optional` **commandPreparations?**: readonly `ReceiptCacheCommand`[]

Bounded prepared SDK inputs, separate from the strategy's markers.

#### markersApplied

> `readonly` **markersApplied**: readonly [`ReceiptCacheMarker`](/docs/api/interfaces/ReceiptCacheMarker)[]

The breakpoints the strategy actually applied, in the order it applied
 them — see [ReceiptCacheMarker](/docs/api/interfaces/ReceiptCacheMarker). Empty when it applied none.

#### strategy

> `readonly` **strategy**: `string` \| `null`

WHICH strategy stood between assembly and the port, or `null` when none
did (9.93.0). The value is the strategy's `name`: for the built-ins,
the caching the provider declared (`'breakpoints'`, `'automatic'`,
`'none'`); older receipts carry the old registry key (`'anthropic'`,
`'openai'`, `'*'`).

`null` is a FACT, not an absence: `LLMCall` and the two message-API
charts hand the port the request assembly built, with nothing in
between, and say so here. `transform` alone could not — `'unchanged'` is
the honest verdict both when a strategy returned what it was given and
when there was no strategy to return anything — which is why the served
view raised `cache-transform` on every view until this field existed.
Now it raises that gap only where a strategy could have rewritten the
request: where this is not `null`, or where no receipt can say.

A receipt minted before 9.93.0 has no key here; a reader treats that as
"cannot say", never as `null` — [StoredReceipt](/docs/api/type-aliases/StoredReceipt) is the shape that
says so, and the one every reader is handed.

#### transform

> `readonly` **transform**: `"unchanged"` \| `"rewritten"` \| `"unknown"`

What the comparison between the request handed TO the cache strategy and
the one it handed back could establish. BRANCH ON THIS, never on
`transformHash === null`:

- `'unchanged'` — the two serialize identically.
- `'rewritten'` — they do not, and `transformHash` fingerprints the
  result.
- `'unknown'`   — one of them could not be serialized at all, so the
  receipt refuses to claim either.

It scopes to the CACHE STRATEGY and to nothing else — see
[RECEIPT\_BOUNDARY](/docs/api/variables/RECEIPT_BOUNDARY).

#### transformHash

> `readonly` **transformHash**: `string` \| `null`

Fingerprint of the request the cache strategy handed back, when it
differed from the one it was given; `null` otherwise. Recompute it with
[transformHashOf](/docs/api/functions/transformHashOf). The value names its scheme: `'chain-v1:…'`
(see [TRANSFORM\_HASH\_PREFIX](/docs/api/variables/TRANSFORM_HASH_PREFIX)), or a bare 16-hex value on a receipt
minted before the prefix existed, which verifies as
`receiptHash(runId, stableJson(request))`.

***

### messages

> `readonly` **messages**: `object`

Defined in: [src/core/agent/receipt/receipt.ts:319](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L319)

#### count

> `readonly` **count**: `number`

#### entries

> `readonly` **entries**: readonly [`ReceiptMessage`](/docs/api/interfaces/ReceiptMessage)[]

#### requestOnly

> `readonly` **requestOnly**: readonly [`ReceiptRequestOnlyMessage`](/docs/api/interfaces/ReceiptRequestOnlyMessage)[]

***

### omittedForAttention?

> `readonly` `optional` **omittedForAttention?**: `ReceiptAttentionOmission`

Defined in: [src/core/agent/receipt/receipt.ts:401](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L401)

What left the window for budget at this iteration's head, before this
request was composed — one hash per evicted turn, each the turn's own
`messages.entries[].hash` as an earlier receipt served it.

Since 9.93.0, absence means the window stage dropped nothing before this
call. Built-in slots do not drop for attention, and `LLMCall` and the
message-API charts have no window. A missing receipt leaves this evidence
unknown (see `no-receipt-on-chart` in the served view).

***

### params

> `readonly` **params**: [`ReceiptParams`](/docs/api/interfaces/ReceiptParams)

Defined in: [src/core/agent/receipt/receipt.ts:390](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L390)

The sampling knobs the call went out with — see [ReceiptParams](/docs/api/interfaces/ReceiptParams).

***

### replayPreparations?

> `readonly` `optional` **replayPreparations?**: readonly `object`[]

Defined in: [src/core/agent/receipt/receipt.ts:306](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L306)

Actual leaf-provider preparation omitted thinking after this port receipt
was minted. Original hashes/measurement/cache verdict remain port-level;
this is an explicit downstream gap, not proof of what a server accepted.

***

### requestMeasurement?

> `readonly` `optional` **requestMeasurement?**: [`RequestMeasurement`](/docs/api/type-aliases/RequestMeasurement)

Defined in: [src/core/agent/receipt/receipt.ts:313](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L313)

Counts of the initial prepared canonical request, including full schemas.
Older recordings have no measurement. No payload, tokens or retry totals.

***

### system

> `readonly` **system**: `object`

Defined in: [src/core/agent/receipt/receipt.ts:314](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L314)

#### chars

> `readonly` **chars**: `number`

#### hash

> `readonly` **hash**: `string`

#### pieces

> `readonly` **pieces**: readonly [`ReceiptPiece`](/docs/api/interfaces/ReceiptPiece)[]

***

### tools

> `readonly` **tools**: `object`

Defined in: [src/core/agent/receipt/receipt.ts:324](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L324)

#### forced

> `readonly` **forced**: `string` \| `null`

The tool the model was forced to answer through, or `null`.

#### names

> `readonly` **names**: readonly `string`[]

#### schemaHashes

> `readonly` **schemaHashes**: `Readonly`\<`Record`\<`string`, `string`\>\>

#### withheld

> `readonly` **withheld**: `"wrap-up"` \| `"evidence-revision"` \| `null`

Why the tool list is empty when it would not otherwise be.

***

### toolSelection?

> `readonly` `optional` **toolSelection?**: `ReceiptToolSelection`

Defined in: [src/core/agent/receipt/receipt.ts:300](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L300)

Visible tool exclusions and competing claims proved on this accepted request.

***

### usage?

> `readonly` `optional` **usage?**: `CallUsageRecord`

Defined in: [src/core/agent/receipt/receipt.ts:403](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/receipt/receipt.ts#L403)

Model usage evidence, when explicitly enabled for this run.
