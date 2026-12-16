**Support** — durable nested approval in a standing host.

The standing host uses this capability only for the dedicated SQLite store. It
verifies the caller through its existing identity door, then binds the approved
answer to the stored occurrence, native gate and exact checkpoint. The store
fences receipt acceptance and envelope writes. Each conditional transition is a
short SQLite transaction. Effect calls and permission checks occur outside them.

The child calls the store's effect method only at the approved operation. The
native runner still owns nested continuation and ordered settlement. The store
writes the receipt identity before the tool can use its admitted projection.
An operator who has stopped a failed worker can re-admit a read of the original
effect. Missing evidence stops recovery without another send.

This Node-only path requires an authenticated standing host and a dedicated
database. It qualifies one consequential effect on the final approval of a
session. The optional [private history reader](history.ts) checks a completed
whole recording by its original scope, reference, digest, run and stage.
It rechecks the host and both read permissions around asynchronous work.
A missing or changed receipt, an expired recording or a legacy session with
no witness leaves the read unavailable. An index alone cannot qualify.
A legacy approval database gains a nullable witness column. The ordinary
session store and native tool-end events stay unchanged. Passed-in permission and effect adapters belong to the
application. See the runnable local example for the exact recovery boundary.
