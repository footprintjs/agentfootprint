import { describe, expect, it } from 'vitest';
import { allow } from './agent/middleware/outcomes.js';
import { captureNestedResultPolicy, nestedResultPolicyIdentity } from './nestedToolResultPolicy.js';

const first = Object.freeze({ name: 'one', onToolResult: () => allow() });
const second = Object.freeze({ name: 'two', onToolResult: () => allow() });
const firstRule = { middleware: first, revision: 'one-v1' };
const secondRule = { middleware: second, revision: 'two-v1' };

describe('nested tool result policy registration', () => {
  it('binds the exact objects and serializes revisions in effective hook order', () => {
    const trusted = captureNestedResultPolicy([firstRule, secondRule])!;
    expect(nestedResultPolicyIdentity([first, second], trusted)).toBe(
      JSON.stringify([
        { name: 'two', revision: 'two-v1' },
        { name: 'one', revision: 'one-v1' },
      ]),
    );
    expect(nestedResultPolicyIdentity([second, first], trusted)).toBeUndefined();
    expect(nestedResultPolicyIdentity([{ ...first }, second], trusted)).toBeUndefined();
  });

  it('requires an immutable registration and keeps the empty-chain case', () => {
    expect(captureNestedResultPolicy([{ ...firstRule, middleware: { ...first } }])).toBeUndefined();
    expect(nestedResultPolicyIdentity([], captureNestedResultPolicy([])!)).toBe('[]');
  });
});
