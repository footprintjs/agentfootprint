---
title: PermissionChecker
---

# Interface: PermissionChecker

Defined in: [src/provider-contract/types.ts:189](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types.ts#L189)

## Properties

### governs?

> `readonly` `optional` **governs?**: readonly [`PermissionCapability`](/docs/api/type-aliases/PermissionCapability)[]

Defined in: [src/provider-contract/types.ts:231](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types.ts#L231)

Which capabilities BEYOND `'tool_call'` this checker asks to be consulted
about (9.11.0). Optional and feature-detected — **absence is NO**.

`'tool_call'` is always asked and needs no declaration. Everything else is
asked only when it appears here AND the other side declares it too:

- a [ToolCapability](/docs/api/type-aliases/ToolCapability) — asked per declared capability, for each
  dispatch of a tool whose `Tool.capabilities` names it, right after
  the `'tool_call'` check allows, so again when that one is asked again.
- `'skill_read'` — asked once per skill when the `read_skill` menu is
  composed (a refused skill's row disappears from what the model is
  offered) and again when the model activates one (a refused activation
  lands as the policy's own message, which the model reads and adapts to).

The reason this exists rather than "just send everything": a checker
written before these values were sent is fail-closed by design, and would
deny a capability it has no rule for. Silence keeps such a checker doing
exactly what it does today. Declare it and the framework starts asking.

#### Example

```ts
a checker that also governs which skills a role may activate
  const checker: PermissionChecker = {
    name: 'my-policy',
    governs: ['skill_read'],
    check: (req) =>
      req.capability === 'skill_read' && req.target === 'skill:payroll'
        ? { result: 'deny', rationale: 'payroll is HR-only' }
        : { result: 'allow' },
  };
```

***

### name

> `readonly` **name**: `string`

Defined in: [src/provider-contract/types.ts:190](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types.ts#L190)

## Methods

### check()

> **check**(`request`): [`PermissionDecision`](/docs/api/interfaces/PermissionDecision) \| `Promise`\<[`PermissionDecision`](/docs/api/interfaces/PermissionDecision)\>

Defined in: [src/provider-contract/types.ts:200](https://github.com/footprintjs/agentfootprint/blob/main/src/provider-contract/types.ts#L200)

May this happen now? Asked before a tool runs, and once more right before it starts when the call waited in
between (for a rule that answers with a promise, stored data, a credential, a person): a permission can be
taken back meanwhile. The second question is about the arguments as they are then, after any change by a
before-tool rule or a person. The tool can get them in another form: the question shows the reference where the
tool `wants` stored data. Where the time layer changes a relative time, into dates or a longer one, the question can show either form.
So one call can be asked about twice. A checker that counts calls must not count its own questions. `sequence`
lists the earlier calls, and is no proof that each of them ran.

#### Parameters

##### request

[`PermissionRequest`](/docs/api/interfaces/PermissionRequest)

#### Returns

[`PermissionDecision`](/docs/api/interfaces/PermissionDecision) \| `Promise`\<[`PermissionDecision`](/docs/api/interfaces/PermissionDecision)\>
