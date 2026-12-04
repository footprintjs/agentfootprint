# Walker — Scoped artifact reads in inner tools

A trusted host can opt in before creating its Agent. Import
`enrollInnerArtifactStore` from `agentfootprint/hosting`, enroll the store
with its checker, parent tool, inner tool and admitted read callbacks, and
configure the Agent with those same instances. The parent calls the selected
inner tool with `ctx.tools.call(name, args, { resolveWants: true })`.

The host must prove one current generation for the exact occurrence, scope and
registration. It retires the generation before changes to relevant permissions,
scope or registrations take effect. At the store, the host calls `admitRead`
immediately before issuing the scoped read, after any preparation. A denied or
unprovable read stops there. Use an authority that controls the actual admission
boundary, including any deferred work.

This enrollment covers fresh, flat Agent calls with an accepted initial parent.
An ineligible call refuses before reading. The tool catalog and ordinary
permission, capability, middleware and tool-entry checks still apply. The
built-in `present` requires model-facing dispatch. Calling its shell through
`ctx.tools` refuses before presentation.

Each enrolled inner call has a native parent address and ordinal. Permission
decisions and saved rows use that address. Rows count reads issued at trusted
host admission, resolved host replies (including a scoped miss), and refs
accepted by the resolver under current authority. A rejected host promise
has no returned reply. These counts are bounded by the two declared refs.
An entered call carries its counts on its parent's saved history projection.
A refused call remains in the saved inner rows. The provider receives neither
projection. Under restricted event serving, the generic redaction vocabulary
continues to mask private occurrence fields.

A configured pointer observer uses the same get-only capability as the enrolled
read. Before the callback, dispatch checks the selected tool's permissions and
capabilities for that inner occurrence. The host generation must still match at
callback entry and redemption. The original entry gate checks permission again
before the tool runs. The scoped reader cannot list alternative references.
