import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { expect, it } from 'vitest';

const file = fileURLToPath(new URL('../../src/core/nestedToolEngine.ts', import.meta.url));

it('holds the optional runtime door to the named engine export', () => {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const imports = source.statements.filter(ts.isImportDeclaration);
  expect(imports.map((node) => node.getText(source))).toEqual([
    "import type { createChildContinuation as DeclaredCreate } from 'footprintjs/child-continuation';",
  ]);
  expect(source.statements.filter(ts.isExportDeclaration)).toHaveLength(0);

  const dynamic: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
      dynamic.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  expect(dynamic).toHaveLength(1);
  expect(dynamic[0]?.arguments[0]?.getText(source)).toBe('specifier');
  expect(source.getText()).toContain(
    "const childContinuationDoor = 'footprintjs/child-continuation';",
  );
});

it('bundles the engine loader even when the continuation subpath is unavailable', async () => {
  const output = await build({
    entryPoints: [file],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    write: false,
    plugins: [
      {
        name: 'missing-child-continuation',
        setup(builder) {
          builder.onResolve({ filter: /^footprintjs\/child-continuation$/ }, () => ({
            errors: [{ text: 'The child-continuation export is unavailable' }],
          }));
        },
      },
    ],
  });
  expect(output.outputFiles[0]?.text).toContain('import(');
});
