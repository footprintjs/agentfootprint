**Map** — the generated closed redaction vocabulary.

# Generated redaction vocabulary

The parent facade owns the vocabulary's types and serving rule. The generator
writes bounded literal shards here from those types. Combined maps check both
missing and unknown keys; spreading shards does not loosen the old closed set.
`node scripts/gen-known-strings.mjs --check` checks every generated map.

This is a whole-literal move required by the file-size ratchet. No word or field
is made public by this folder. The public facade and redaction behavior stay
the same; the new event's registered fields are the only vocabulary additions.

## Carrying local changes over a release

Start with the target checkout's lockfile and an installed development toolchain
(`npm ci` from the repository root). Use the generator from that checkout.

1. Resolve the source conflicts first, including payload types, event registries,
   and the `LibraryWord` and `FieldName` unions in `src/redaction/knownStrings.ts`.
   Keep only reviewed public words and keys. A change to the classification of
   private text needs independent review.
2. Leave any conflicts inside the generated maps for the generator. At the
   repository root, run the following commands. They regenerate both combined
   maps and their numbered shards, using the TypeScript unions as input.

   ```sh
   node scripts/gen-known-strings.mjs
   node scripts/gen-known-strings.mjs --check
   git diff -- src/redaction/knownStrings
   npm test -- src/redaction/knownStrings/value-rule.test.ts
   npm run test:types
   ```

3. Review every changed word and field, including new untracked shards. If an
   old numbered shard is absent from the regenerated map's imports, check its
   generated header and references before removing that obsolete shard. The
   checker compares the expected outputs only. Resolve hand-written README or
   test conflicts separately. Stage the reviewed source fixes and generated
   files individually, then run `git diff --cached --check` and
   `git diff --name-only --diff-filter=U`. Continue the merge or rebase only
   when there are no unmerged paths, all checks pass and no unrelated edits
   are staged. Repeat for each replayed commit that conflicts.

A clean generated map only establishes consistency with the source unions.
Keep the application's own evidence and recall regression tests alongside
each carried patch. Changing strings here cannot add an evidence rule.
