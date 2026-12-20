---
title: RequestedFactDisplay
---

# Interface: RequestedFactDisplay

Defined in: [src/answer-validation/explanation/scalar.ts:7](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/scalar.ts#L7)

App-approved plain text. Use a noun such as "rain" or "peak latency".

## Properties

### discloseComparison?

> `readonly` `optional` **discloseComparison?**: `boolean`

Defined in: [src/answer-validation/explanation/scalar.ts:16](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/scalar.ts#L16)

Permit a notice about disagreement or missing corroboration for this
field's enrolled observation. Off by default. No peer value is copied.

***

### label

> `readonly` **label**: `string`

Defined in: [src/answer-validation/explanation/scalar.ts:8](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/scalar.ts#L8)

***

### scoped

> `readonly` **scoped**: `boolean`

Defined in: [src/answer-validation/explanation/scalar.ts:13](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/scalar.ts#L13)

True only for a complete, authorized record covering the right run,
request, subject, interval, attempt and source. Otherwise show uncertainty.

***

### unit?

> `readonly` `optional` **unit?**: `string`

Defined in: [src/answer-validation/explanation/scalar.ts:10](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/scalar.ts#L10)

Suffix for a checked number, including any space, e.g. " ms".
