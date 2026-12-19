---
title: RequestedFactDisplay
---

# Interface: RequestedFactDisplay

Defined in: [src/answer-validation/explanation/scalar.ts:6](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/scalar.ts#L6)

App-approved plain text. Use a noun such as "rain" or "peak latency".

## Properties

### discloseComparison?

> `readonly` `optional` **discloseComparison?**: `boolean`

Defined in: [src/answer-validation/explanation/scalar.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/scalar.ts#L15)

Permit a notice about disagreement or missing corroboration for this
field's enrolled observation. Off by default. No peer value is copied.

***

### label

> `readonly` **label**: `string`

Defined in: [src/answer-validation/explanation/scalar.ts:7](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/scalar.ts#L7)

***

### scoped

> `readonly` **scoped**: `boolean`

Defined in: [src/answer-validation/explanation/scalar.ts:12](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/scalar.ts#L12)

True only for a complete, authorized record covering the right run,
request, subject, interval, attempt and source. Otherwise show uncertainty.

***

### unit?

> `readonly` `optional` **unit?**: `string`

Defined in: [src/answer-validation/explanation/scalar.ts:9](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/scalar.ts#L9)

Suffix for a checked number, including any space, e.g. " ms".
