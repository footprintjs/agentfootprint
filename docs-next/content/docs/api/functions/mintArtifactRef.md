---
title: mintArtifactRef
---

# Function: mintArtifactRef()

> **mintArtifactRef**(`pointer?`): `string`

Defined in: [src/artifacts/naming.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/artifacts/naming.ts#L48)

Mint a fresh, opaque, never-content-derived ref.

Rejection sampling keeps the distribution uniform (256 % 62 ≠ 0, so a bare
modulo would bias the low end of the alphabet — cosmetically fine,
cryptographically sloppy, and cheap to do right).

## Parameters

### pointer?

`boolean` = `false`

## Returns

`string`
