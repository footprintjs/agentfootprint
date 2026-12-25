import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../..');
const eslint = new ESLint({ cwd: root });

/** Every engine export that an older supported engine lacks: one file, one public door, one name each. */
interface Bridge {
  readonly path: string;
  readonly door: string;
  readonly name: string;
}
const bridges: readonly Bridge[] = [
  {
    path: 'src/trace-toolpack/storedCauseReader.ts',
    door: 'footprintjs/trace',
    name: 'readStoredCapture',
  },
  { path: 'src/lib/refuseAnswer.ts', door: 'footprintjs', name: 'refuseAnswer' },
];

/** This is an optional-export exception, not permission to read arbitrary door namespaces. */
function violations({ path, door, name }: Bridge, text: string): string[] {
  const parsed = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const imports = parsed.statements.filter(ts.isImportDeclaration);
  const named = imports.filter((entry) => entry.importClause?.isTypeOnly);
  const namespaces = imports.filter(
    (entry) =>
      entry.importClause?.namedBindings && ts.isNamespaceImport(entry.importClause.namedBindings),
  );
  const errors: string[] = [];
  if (imports.length !== 2) errors.push('only the named type and one namespace import are allowed');
  if (
    imports.some(
      (entry) => !ts.isStringLiteral(entry.moduleSpecifier) || entry.moduleSpecifier.text !== door,
    )
  )
    errors.push('only the declared public door is allowed');
  const bindings = named[0]?.importClause?.namedBindings;
  const declared = bindings && ts.isNamedImports(bindings) ? bindings.elements[0] : undefined;
  if (
    named.length !== 1 ||
    !declared ||
    !bindings ||
    !ts.isNamedImports(bindings) ||
    bindings.elements.length !== 1 ||
    declared.propertyName?.text !== name
  )
    errors.push('one named type must preserve compile-time door ownership');
  if (namespaces.length !== 1) errors.push('exactly one namespace is allowed');
  const namespace = namespaces[0]?.importClause?.namedBindings;
  const namespaceName =
    namespace && ts.isNamespaceImport(namespace) ? namespace.name.text : undefined;
  const namespaceUses: ts.Identifier[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === namespaceName) namespaceUses.push(node);
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  if (namespaceUses.length !== 2) errors.push('namespace reads are limited to the declared lookup');
  const declarations = parsed.statements
    .filter(ts.isVariableStatement)
    .flatMap((entry) => [...entry.declarationList.declarations]);
  const candidate = declarations.find(
    (entry) => ts.isIdentifier(entry.name) && entry.name.text === 'candidate',
  );
  const lookup = candidate?.initializer;
  if (
    !lookup ||
    !ts.isCallExpression(lookup) ||
    !ts.isPropertyAccessExpression(lookup.expression) ||
    lookup.expression.expression.getText(parsed) !== 'Reflect' ||
    lookup.expression.name.text !== 'get' ||
    lookup.arguments.length !== 2 ||
    lookup.arguments[0]?.getText(parsed) !== namespaceName ||
    !ts.isStringLiteral(lookup.arguments[1]!) ||
    lookup.arguments[1].text !== name
  )
    errors.push('only the one declared export can be looked up');
  const published = declarations.find(
    (entry) => ts.isIdentifier(entry.name) && entry.name.text === name,
  );
  const type = published?.type;
  if (
    !declared ||
    !type ||
    !ts.isUnionTypeNode(type) ||
    !type.types.some(
      (entry) => ts.isTypeQueryNode(entry) && entry.exprName.getText(parsed) === declared.name.text,
    ) ||
    !type.types.some((entry) => entry.kind === ts.SyntaxKind.UndefinedKeyword)
  )
    errors.push('the optional export must retain the named type');
  if ((text.match(/eslint-disable-next-line no-restricted-syntax/g) ?? []).length !== 1)
    errors.push('only one line has a justified namespace exception');
  return errors;
}

describe.each(bridges)('the optional engine export $name', (bridge) => {
  const { path, door, name } = bridge;
  const file = resolve(root, path);
  const source = readFileSync(file, 'utf8');
  const binding = /import \* as (\w+)/.exec(source)![1];
  const namespace = `import * as ${binding} from '${door}';`;

  it('pins the actual bridge to one export and one public door with a named type', () => {
    expect(violations(bridge, source)).toEqual([]);
  });

  it('keeps the bridge clean under the real lint policy', async () => {
    expect((await eslint.lintText(source, { filePath: file }))[0].messages).toEqual([]);
  });

  it.each([
    [namespace, namespace.replace(`'${door}'`, "'foottrace'")],
    [`, '${name}')`, ", 'controlDepRecorder')"],
    [`import type { ${name} as `, 'import type { controlDepRecorder as '],
    [' | undefined =', ' | unknown ='],
  ])('rejects changing the actual bridge boundary: %s', (before, after) => {
    const changed = source.replace(before, after);
    expect(changed).not.toBe(source);
    expect(violations(bridge, changed).length).toBeGreaterThan(0);
  });

  it('does not excuse a second namespace import in the bridge itself', async () => {
    const changed = source + "\nimport * as escaped from 'foottrace'; export { escaped };\n";
    const messages = (await eslint.lintText(changed, { filePath: file }))[0].messages;
    expect(
      messages.some(
        (message) => message.ruleId === 'no-restricted-syntax' && message.severity === 2,
      ),
    ).toBe(true);
    expect(violations(bridge, changed).length).toBeGreaterThan(0);
  });

  it.each(['.controlDepRecorder', '["controlDepRecorder"]'])(
    'refuses an additional namespace member read: %s',
    (member) => {
      const extra = `\nexport const escaped = ${binding}${member};\n`;
      expect(violations(bridge, source + extra).length).toBeGreaterThan(0);
      const destructured = `\nexport const { controlDepRecorder: escaped } = ${binding};\n`;
      expect(violations(bridge, source + destructured).length).toBeGreaterThan(0);
    },
  );
});

it.each(['footprintjs', 'footprintjs/trace', 'foottrace', 'foottrace/cause'])(
  'retains the namespace fence in every ordinary source file for %s',
  async (door) => {
    const text = `import * as producer from '${door}'; export { producer };`;
    const messages = (
      await eslint.lintText(text, {
        filePath: resolve(root, 'src/trace-toolpack/causeContext.ts'),
      })
    )[0].messages;
    expect(
      messages.some(
        (message) => message.ruleId === 'no-restricted-syntax' && message.severity === 2,
      ),
    ).toBe(true);
  },
);
