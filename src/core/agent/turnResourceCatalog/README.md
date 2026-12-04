**Mixed** — capture a scoped resource directory at turn start and reopen the retained snapshot for an authorized reader.
`types.ts` defines the **Map** of host grants and snapshot addresses. The **Fold** in `snapshot.ts` projects the bounded frame. The **Lens** in `read.ts` verifies the address and recording grant before returning rows.

The host supplies the resource rows as of the start of the turn. The Agent binds each continued native leg to the original snapshot. The Bedrock adapter checks the current grant before each SDK send.
