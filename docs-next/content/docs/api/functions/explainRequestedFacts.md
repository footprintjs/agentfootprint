---
title: explainRequestedFacts
---

# Function: explainRequestedFacts()

> **explainRequestedFacts**(`__namedParameters`): readonly [`RequestedFactExplanation`](/docs/api/interfaces/RequestedFactExplanation)[] \| `undefined`

Defined in: [src/answer-validation/explanation/facts.ts:206](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L206)

Compose authorized, requested facts in declaration order after settlement.
Only a supported number or boolean can contribute a value. Missing scope gives
uncertainty. A refusal, mismatched candidate or missing permission yields no
answer. This reader performs no lookup, correction or change to the report.

## Parameters

### \_\_namedParameters

[`ExplainRequestedFactsOptions`](/docs/api/interfaces/ExplainRequestedFactsOptions)

## Returns

readonly [`RequestedFactExplanation`](/docs/api/interfaces/RequestedFactExplanation)[] \| `undefined`
