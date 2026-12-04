import { copyJson, ownData, readOwnList } from '../lib/boundedJson.js';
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
   * return a digest. Serving the record requires its own current authority.
   */
  readonly admit: (row: InitialArgumentAdmission, digest: string) => string | undefined;
}

interface Registration {
  readonly constraint: InitialArgumentConstraint;
  readonly execute: Tool['execute'];
  readonly receiver: object;
  readonly schema: Tool['schema'];
}

export const ARGUMENT_ADMISSION_UNAVAILABLE = 'Tool argument admission is unavailable.';
const registrations = new WeakMap<object, Registration>();
const nameRule = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** Enroll a flat registered tool for the Agent's initial model-call path. */
export function withInitialArgumentConstraint<TArgs, TResult>(
  tool: Tool<TArgs, TResult>,
  constraint: InitialArgumentConstraint,
): Tool<TArgs, TResult> {
  const { sourceId, argument, read, admit } = constraint;
  const selectors = Object.freeze([...(constraint.selectors ?? [])]);
  const names = [argument, ...selectors];
  const { schema: originalSchema, execute, capabilities, ...fields } = tool;
  const properties = ownData(ownData(originalSchema.inputSchema).properties);
  if (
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
    typeof read !== 'function' ||
    typeof admit !== 'function' ||
    tool.wants !== undefined ||
    tool.period !== undefined ||
    tool.search !== undefined ||
    tool.checkIn !== undefined
  )
    throw new TypeError('Expected a static flat tool and one declared string argument constraint.');

  const schema = copyJson(originalSchema, 32_768, true) as Tool['schema'];
  const guarded = Object.freeze({
    ...fields,
    schema,
    ...(capabilities !== undefined && { capabilities: Object.freeze([...capabilities]) }),
    execute(): never {
      throw new Error(ARGUMENT_ADMISSION_UNAVAILABLE);
    },
  });
  registrations.set(guarded, {
    constraint: Object.freeze({ sourceId, argument, selectors, read, admit }),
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
