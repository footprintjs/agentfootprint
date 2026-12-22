---
title: DeliveredNegative
---

# Interface: DeliveredNegative

Defined in: [src/events/payloads/answer.ts:77](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L77)

One library-written negative statement, shared by delivery and its event.

## Properties

### about?

> `readonly` `optional` **about?**: `string` \| `number`

Defined in: [src/events/payloads/answer.ts:81](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L81)

The single public population value derived from admitted searches, never model wording.
Omitted for multiple or unknown subjects; their individual scopes remain in the statement.

***

### delivery

> `readonly` **delivery**: `"record-composed"`

Defined in: [src/events/payloads/answer.ts:84](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L84)

***

### kind

> `readonly` **kind**: `"unknown"` \| `"none"` \| `"not-found"` \| `"complete"`

Defined in: [src/events/payloads/answer.ts:78](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L78)

***

### restsOn

> `readonly` **restsOn**: readonly `string`[]

Defined in: [src/events/payloads/answer.ts:82](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L82)

***

### statement

> `readonly` **statement**: `string`

Defined in: [src/events/payloads/answer.ts:83](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L83)

***

### version

> `readonly` **version**: `string`

Defined in: [src/events/payloads/answer.ts:85](https://github.com/footprintjs/agentfootprint/blob/main/src/events/payloads/answer.ts#L85)
