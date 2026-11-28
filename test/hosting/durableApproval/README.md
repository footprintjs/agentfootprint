# Durable approval product-path tests

The worker uses the public approval store, the normal standing host and the
existing Finance fixture. The fake effect database is separate from the host
database, so the worker can exit after applying an effect and before accepting
its receipt. The case runner opens fresh workers and compares actual host
replies, model tool values and native event payloads.
