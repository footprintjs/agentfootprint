---
title: ActionAcknowledgment
---

# Type Alias: ActionAcknowledgment

> **ActionAcknowledgment** = \{ `state`: `"withheld"` \| `"unbound"` \| `"invalid"`; \} \| \{ `assessment`: [`ActionClaimAssessment`](/docs/api/interfaces/ActionClaimAssessment); `binding`: [`ActionClaimBinding`](/docs/api/interfaces/ActionClaimBinding); `fields`: readonly [`ActionAcknowledgmentField`](/docs/api/interfaces/ActionAcknowledgmentField)[]; `parser`: `"unreported"` \| `"changed"` \| `"unchanged"`; `ruleVersion`: `"action-acknowledgment/1"`; `source`: `"structured"` \| `"english"` \| `"exact"`; `state`: `"recorded"`; \}

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:81](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L81)

Private account. Only assessment.reply is a candidate for display.
