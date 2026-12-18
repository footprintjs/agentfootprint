---
type: added
---
**Check whether an answer claims a longer period than the evidence covers.**
Pass `timeClaim` to `.namesAndNumbersFromEvidence()` to compare one declared
interval with the requested time, the tool's actual read, retention and optional
sample coverage. The assessment keeps the decisions before and after correction.
Assist reports the gap. Guard and rails can use one shared correction with tools
off. Rails withholds a persistent overclaim or a rejected typed candidate.
Omit the option to keep the existing behavior.
