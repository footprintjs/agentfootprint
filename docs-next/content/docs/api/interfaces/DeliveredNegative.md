---
title: DeliveredNegative
---

# Interface: DeliveredNegative

Defined in: [src/events/payloads/answer.ts:71](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L71)

One library-written negative statement, shared by delivery and its event.

## Properties

### about?

> `readonly` `optional` **about?**: `string` \| `number`

Defined in: [src/events/payloads/answer.ts:75](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L75)

The single public population value derived from admitted searches, never model wording.
Omitted for multiple or unknown subjects; their individual scopes remain in the statement.

***

### delivery

> `readonly` **delivery**: `"record-composed"`

Defined in: [src/events/payloads/answer.ts:78](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L78)

***

### kind

> `readonly` **kind**: `"unknown"` \| `"none"` \| `"not-found"` \| `"complete"`

Defined in: [src/events/payloads/answer.ts:72](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L72)

***

### restsOn

> `readonly` **restsOn**: readonly `string`[]

Defined in: [src/events/payloads/answer.ts:76](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L76)

***

### statement

> `readonly` **statement**: `string`

Defined in: [src/events/payloads/answer.ts:77](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L77)

***

### version

> `readonly` **version**: `string`

Defined in: [src/events/payloads/answer.ts:79](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L79)
