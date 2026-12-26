import { copyJson, ownData, readOwnList } from '../lib/boundedJson.js';
import { isProxyValue } from '../lib/isProxyValue.js';
import type { CallOccurrenceKey } from '../lib/callOccurrence.js';
import type { Tool } from './tools.js';

type Scalar = string | number | boolean | null;

export interface InitialArgumentConstraintInput {
  readonly identity: Readonly<{ tenant?: string; principal?: string; conversationId: string }>;
  readonly selectors: Readonly<Record<string, Scalar>>;
}

export interface InitialArgumentAdmission extends InitialArgumentConstraintInput {
  readonly phase: 'initial';
  readonly runId: string;
  readonly runtimeStageId: string;
  readonly callOccurrenceKey: CallOccurrenceKey;
  readonly toolName: string;
  readonly sourceId: string;
  readonly argument: string;
  readonly value: string;
  readonly revision: string;
  readonly allowed: readonly string[];
}

export interface InitialArgumentConstraint {
  readonly sourceId: string;
  readonly argument: string;
  readonly selectors?: readonly string[];
  /** Allow other declared JSON arguments on a standalone tool. The source
   * and stored receipt still describe only the constrained value and selectors. */
  readonly additionalArguments?: 'declared';
  readonly read: (
    input: InitialArgumentConstraintInput,
    signal?: AbortSignal,
  ) =>
    | { readonly revision: string; readonly allowed: readonly string[] }
    | undefined
    | Promise<{ readonly revision: string; readonly allowed: readonly string[] } | undefined>;
  /**
   * The same host owns current permission, revision and the admission store.
   * Compare them and persist this exact row synchronously. Return the supplied
   * digest only after acknowledged acceptance. An uncertain write must not
   * return a digest. With additionalArguments enabled, effectiveArgs is the
   * frozen complete call for current permission. Serving the record requires
   * its own current authority.
   */
  readonly admit: (
    row: InitialArgumentAdmission,
    digest: string,
    effectiveArgs?: Readonly<Record<string, unknown>>,
  ) => string | undefined;
}

/** What the host confirmed about this value in its own source revision. */
export interface InitialArgumentMembershipAdmission
  extends Omit<InitialArgumentAdmission, 'allowed'> {
  readonly member: boolean;
}

type MembershipDecision = { readonly revision: string; readonly member: boolean };

/** Check one value against a host-owned set without serving the set to the agent. */
export interface InitialArgumentMembershipConstraint
  extends Omit<InitialArgumentConstraint, 'read' | 'admit'> {
  readonly read?: never;
  readonly membership: (
    input: InitialArgumentConstraintInput & { readonly value: string },
    signal?: AbortSignal,
  ) => MembershipDecision | undefined | Promise<MembershipDecision | undefined>;
  /** Check current permission, revision and membership and persist this exact row.
   * Acknowledge both positive and negative decisions by returning the supplied digest. */
  readonly admit: (
    row: InitialArgumentMembershipAdmission,
    digest: string,
    effectiveArgs?: Readonly<Record<string, unknown>>,
  ) => string | undefined;
}

type Constraint = InitialArgumentConstraint | InitialArgumentMembershipConstraint;

interface Registration {
  readonly constraint: Constraint;
  readonly execute: Tool['execute'];
  readonly receiver: object;
  readonly schema: Tool['schema'];
}

export const ARGUMENT_ADMISSION_UNAVAILABLE = 'Tool argument admission is unavailable.';
const registrations = new WeakMap<object, Registration>();
const nameRule = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

// Keep native declarations even when a class exposes them through a getter.
// Schema, invocation, capabilities and credentials have dedicated captures.
const toolDeclarations = {
  retryIdentity: true,
  wants: true,
  checkIn: true,
  checkInComponent: true,
  source: true,
  resultCeiling: true,
  resultClass: true,
  resultKind: true,
  resultColumns: true,
  resultRowsets: true,
  owner: true,
  argumentsFrom: true,
  composedOf: true,
  gates: true,
  repeatedWhen: true,
  askOrAssume: true,
  period: true,
  search: true,
  effects: true,
  script: true,
  displayName: true,
} satisfies Record<Exclude<keyof Tool, 'schema' | 'execute' | 'capabilities' | 'needs'>, true>;
const toolDeclarationNames = Object.keys(toolDeclarations) as (keyof typeof toolDeclarations)[];

function captureCredentialNeed({ credential, scopes, mode }: NonNullable<Tool['needs']>) {
  return Object.freeze({
    credential,
    ...(scopes !== undefined && { scopes: Object.freeze([...scopes]) }),
    ...(mode !== undefined && { mode }),
  });
}

/** Enroll a flat registered tool for the Agent's initial model-call path. */
export function withInitialArgumentConstraint<TArgs, TResult>(
  tool: Tool<TArgs, TResult>,
  constraint: InitialArgumentMembershipConstraint,
): Tool<TArgs, TResult>;
export function withInitialArgumentConstraint<TArgs, TResult>(
  tool: Tool<TArgs, TResult>,
  constraint: InitialArgumentConstraint,
): Tool<TArgs, TResult>;
export function withInitialArgumentConstraint<TArgs, TResult>(
  tool: Tool<TArgs, TResult>,
  constraint: Constraint,
): Tool<TArgs, TResult> {
  const { sourceId, argument, additionalArguments } = constraint;
  const callbacks =
    'membership' in constraint
      ? { membership: constraint.membership, admit: constraint.admit }
      : { read: constraint.read, admit: constraint.admit };
  const selectors = Object.freeze([...(constraint.selectors ?? [])]);
  const names = [argument, ...selectors];
  const { schema: originalSchema, execute, capabilities, needs, ...fields } = tool;
  for (const name of toolDeclarationNames) {
    if (Object.hasOwn(fields, name)) continue;
    const declaration = tool[name];
    if (declaration !== undefined)
      Object.defineProperty(fields, name, { value: declaration, enumerable: true });
  }
  const properties = ownData(ownData(originalSchema.inputSchema).properties);
  if (
    (additionalArguments !== undefined && additionalArguments !== 'declared') ||
    typeof argument !== 'string' ||
    !nameRule.test(argument) ||
    typeof sourceId !== 'string' ||
    !sourceId ||
    sourceId.length > 128 ||
    selectors.length > 3 ||
    new Set(names).size !== names.length ||
    !names.every((name) => nameRule.test(name) && Object.hasOwn(properties, name)) ||
    ownData(properties[argument]).type !== 'string' ||
    typeof execute !== 'function' ||
    ('membership' in constraint
      ? 'read' in constraint || typeof callbacks.membership !== 'function'
      : typeof callbacks.read !== 'function') ||
    typeof callbacks.admit !== 'function' ||
    fields.wants !== undefined ||
    fields.period !== undefined ||
    fields.search !== undefined ||
    fields.checkIn !== undefined
  )
    throw new TypeError('Expected a static flat tool and one declared string argument constraint.');

  const schema = copyJson(originalSchema, 32_768, true) as Tool['schema'];
  const guarded = Object.freeze({
    ...fields,
    schema,
    ...(needs !== undefined && { needs: captureCredentialNeed(needs) }),
    ...(capabilities !== undefined && { capabilities: Object.freeze([...capabilities]) }),
    execute(): never {
      throw new Error(ARGUMENT_ADMISSION_UNAVAILABLE);
    },
  });
  registrations.set(guarded, {
    constraint: Object.freeze({ sourceId, argument, selectors, additionalArguments, ...callbacks }),
    execute: execute as Tool['execute'],
    receiver: tool,
    schema,
  });
  return guarded;
}

export function initialArgumentConstraintOf(tool: Tool): Registration | undefined {
  return registrations.get(tool);
}

export function readAllowedArgumentValues(value: unknown) {
  const { revision, allowed } = ownData(value, ['revision', 'allowed']);
  const list = readOwnList(allowed, 64);
  if (
    typeof revision !== 'string' ||
    !revision ||
    revision.length > 256 ||
    list === undefined ||
    list.unread !== 0 ||
    !list.entries.every((entry): entry is string => typeof entry === 'string') ||
    new Set(list.entries).size !== list.entries.length
  )
    throw new Error(ARGUMENT_ADMISSION_UNAVAILABLE);
  const values = copyJson(list.entries, 4_096, true, 1) as readonly string[];
  return { revision, allowed: values };
}

/** Read only the two data properties the host owes for this lookup. */
export function readMembershipDecision(input: unknown): MembershipDecision {
  if (
    input === null ||
    typeof input !== 'object' ||
    isProxyValue(input) ||
    Array.isArray(input) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
    Object.hasOwn(input, 'allowed')
  )
    throw new Error(ARGUMENT_ADMISSION_UNAVAILABLE);
  const revisionField = Object.getOwnPropertyDescriptor(input, 'revision');
  const memberField = Object.getOwnPropertyDescriptor(input, 'member');
  const revision: unknown = revisionField?.value;
  const member: unknown = memberField?.value;
  if (
    typeof revision !== 'string' ||
    !revision ||
    revision.length > 256 ||
    typeof member !== 'boolean' ||
    !revisionField?.enumerable ||
    !memberField?.enumerable
  )
    throw new Error(ARGUMENT_ADMISSION_UNAVAILABLE);
  return { revision, member };
}
