---
title: LLMCallHooks
---

# Interface: LLMCallHooks

Defined in: [src/provider-contract/types/provider.ts:142](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L142)

v7.8 — optional per-call hooks the CALLER hands a provider.

Lets a resilience decorator report what it did to whoever invoked it,
without the decorator knowing anything about runs, scopes, or events.
The channel rides the CALL (not the factory) because decorators are
constructed by the consumer before any run exists.

Passed by agentfootprint's in-run LLM call sites, which translate each
report into an already-declared typed event with real correlation ids.
Outside a run nothing passes hooks, so `hooks` is `undefined` and every
report site short-circuits — standalone decorator behaviour is
unchanged.

⚠ **IF YOU WRITE A PROVIDER WRAPPER, FORWARD THIS PARAMETER.** It is the
one silent-failure trap in the design. A wrapper that declares
`complete(req)` and calls `inner.complete(req)` still type-checks
perfectly — `hooks` is optional, and TypeScript has never rejected an
implementation for taking FEWER parameters than its signature — so
dropping it produces no compile error, no runtime error, and no test
failure. What it produces is a decorated provider that goes DARK the
moment it is placed underneath: the reports still happen, and nothing
receives them. Every wrapper shipped in this library forwards (the three
`src/resilience/` decorators, and EVERY class-form / Azure-shaped wrapper
in `src/adapters/llm/` — `foundry()` and `foundryLocal()` included; the
count is deliberately not written down, because a stale count reads as an
unaudited wrapper), so the trap can only be sprung by a
consumer-authored wrapper — `myWrapper(withRetry(p))`. There is no way to
police it from here; the only defence is this note and the one in the
resilience guide's "honest limits".

## Properties

### onReplayPrepared?

> `readonly` `optional` **onReplayPrepared?**: (`preparation`) => `void`

Defined in: [src/provider-contract/types/provider.ts:150](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L150)

The actual leaf provider omitted eligible completed-turn thinking before
transport. Wrappers forward this channel unchanged, like onResilience.
The run records metadata and keeps the permitted omission in its history.

#### Parameters

##### preparation

`ReplayPreparation`

#### Returns

`void`

***

### onResilience?

> `readonly` `optional` **onResilience?**: (`report`) => `void`

Defined in: [src/provider-contract/types/provider.ts:159](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L159)

Called once per resilience decision (a fallback, a retry, a
recovery). Decorators forward this hook inward unchanged, so a
stack of decorators produces one concatenated report stream with no
duplication.

#### Parameters

##### report

[`ResilienceReport`](/docs/api/type-aliases/ResilienceReport)

#### Returns

`void`

***

### onUsageReported?

> `readonly` `optional` **onUsageReported?**: (`usage`) => `void`

Defined in: [src/provider-contract/types/provider.ts:144](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types/provider.ts#L144)

Publish the latest cumulative usage actually reported for this provider attempt.

#### Parameters

##### usage

[`ReportedUsage`](/docs/api/interfaces/ReportedUsage)

#### Returns

`void`
