import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../..');
const execution = 'src/core/agent/stages/toolCalls/execution';
const owners = [
  ['initialInvocation.ts', 'startInitialExecution', 'frame.env.signal', 'result'],
  ['resumedInvocation.ts', 'tool.execute', 'env.signal'],
  ['nestedTool.ts', 'tool.execute', 'signal'],
] as const;

function awaitedCall(node: ts.Node | undefined): ts.CallExpression | undefined {
  return node && ts.isAwaitExpression(node) && ts.isCallExpression(node.expression)
    ? node.expression
    : undefined;
}

function assignmentValue(statement: ts.Statement): ts.Expression | undefined {
  if (!ts.isExpressionStatement(statement)) return undefined;
  const assignment = statement.expression;
  return ts.isBinaryExpression(assignment) &&
    assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ? assignment.right
    : undefined;
}

function startedResult(
  statement: ts.Statement,
  parsed: ts.SourceFile,
  execute: string,
  property: string,
): ts.Identifier | undefined {
  if (!ts.isVariableStatement(statement)) return undefined;
  for (const { name, initializer } of statement.declarationList.declarations) {
    if (
      !initializer ||
      !ts.isCallExpression(initializer) ||
      initializer.expression.getText(parsed) !== execute ||
      !ts.isObjectBindingPattern(name)
    )
      continue;
    const binding = name.elements.find(
      (element) => (element.propertyName ?? element.name).getText(parsed) === property,
    );
    if (binding && ts.isIdentifier(binding.name)) return binding.name;
  }
  return undefined;
}

function violationOf(
  fileName: string,
  text: string,
  execute: string,
  runSignal: string,
  resultProperty?: string,
): string | undefined {
  const parsed = ts.createSourceFile(fileName, text, ts.ScriptTarget.ES2022, true);
  const invocationTries: ts.TryStatement[] = [];
  const protectedStart = (statement: ts.Statement) =>
    resultProperty === undefined
      ? undefined
      : startedResult(statement, parsed, execute, resultProperty);
  const isExecute = (statement: ts.Statement): boolean =>
    resultProperty === undefined
      ? awaitedCall(assignmentValue(statement))?.expression.getText(parsed) === execute
      : protectedStart(statement) !== undefined;
  const visit = (node: ts.Node): void => {
    if (ts.isTryStatement(node) && node.tryBlock.statements.some(isExecute)) {
      invocationTries.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  if (invocationTries.length !== 1) return 'expected one tool execution try block';
  const invocation = invocationTries[0]!;
  if (resultProperty !== undefined) {
    const statements = invocation.tryBlock.statements;
    const start = statements.findIndex(isExecute);
    const result = protectedStart(statements[start]!)?.text;
    const awaitsResult = statements.slice(start + 1).some((statement) => {
      const value = assignmentValue(statement);
      return (
        value !== undefined &&
        ts.isAwaitExpression(value) &&
        ts.isIdentifier(value.expression) &&
        value.expression.text === result
      );
    });
    if (!awaitsResult) return 'the execution try must await the started tool result';
  }

  // The finally runs before a result leaves the try or a throw reaches the
  // surrounding pause handler. Drain first so neither path can miss a verdict.
  const first = invocation.finallyBlock?.statements[0];
  const close = first && ts.isExpressionStatement(first) && awaitedCall(first.expression);
  if (
    !close ||
    close.expression.getText(parsed) !== 'binding.close' ||
    close.arguments.length !== 1 ||
    close.arguments[0]?.getText(parsed) !== runSignal
  ) {
    return 'the execution finally must start by awaiting admission close with the run signal';
  }
  return undefined;
}

describe.each(owners)('%s admission close', (name, execute, signal, resultProperty?) => {
  const file = resolve(root, execution, name);
  const source = readFileSync(file, 'utf8');

  it('waits for the admission close before handling the tool outcome', () => {
    expect(violationOf(file, source, execute, signal, resultProperty)).toBeUndefined();
  });

  it('flags a missing await in source text', () => {
    const call = `binding.close(${signal})`;
    const changed = source.replace(`await ${call}`, call);
    expect(changed).not.toBe(source);
    expect(violationOf(file, changed, execute, signal, resultProperty)).toBe(
      'the execution finally must start by awaiting admission close with the run signal',
    );
  });

  if (resultProperty !== undefined) {
    it('flags a started tool result that is no longer awaited', () => {
      const changed = source.replace(`await ${resultProperty};`, `${resultProperty};`);
      expect(changed).not.toBe(source);
      expect(violationOf(file, changed, execute, signal, resultProperty)).toBe(
        'the execution try must await the started tool result',
      );
    });
  }
});
