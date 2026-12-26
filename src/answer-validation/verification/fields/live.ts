import { readCallOccurrenceKey } from '../../../lib/callOccurrence.js';
import { toolBytesOf } from '../../../lib/toolBytes.js';
import { copyJson } from '../../../lib/boundedJson.js';
import { originalFact } from '../observation/fact.js';
import type { LLMMessage } from '../../../provider-contract/types.js';
import type { AnswerToolCallsView, ResolvedAnswerValidation } from '../../types.js';
import {
  bodyDigest,
  fieldBody,
  project,
  scalar,
  selectFields,
  structured,
  type Entry,
  type ServedFieldPlan,
} from './projection.js';
import { SearchRun } from './search.js';
import { restoreSearch, type SearchCatalog } from './search/resume.js';
import { projectionOf } from './enrollment.js';

const scopes = new WeakMap<object, ServedRun>();
const views = new WeakMap<AnswerToolCallsView, ServedRun>();

export function openServedRun(
  config: ResolvedAnswerValidation | undefined,
  resume?: SearchCatalog,
) {
  const plan = config && projectionOf(config.validate);
  if (resume && (!plan?.hostRead || !plan.searches)) return;
  return plan && new ServedRun(plan, resume);
}

export function servedRun(scope: object) {
  return scopes.get(scope);
}

/** A direct host reading can stand alone. A search also needs the native occurrence. */
export function hostReadMatches(calls: AnswerToolCallsView, id: string, needsSearch: boolean) {
  const live = views.get(calls);
  return live ? live.matchesHostRead(id, needsSearch) : !needsSearch;
}

export function servedSnapshot(calls: AnswerToolCallsView, reader: object, id: string) {
  const live = views.get(calls);
  if (live && live.plan === projectionOf(reader)) return live.read(id);
  return;
}

/** Owned by one fresh native component. No value or capability goes on chart state. */
export class ServedRun {
  private entry?: Entry;
  private directId?: string;
  search?: SearchRun;
  private snapshot?: ReturnType<typeof project>;
  private closed = false;
  private visible?: () => boolean;
  constructor(readonly plan: ServedFieldPlan, private readonly resume?: SearchCatalog) {}

  /** Rebind only an already settled host read. A fresh lookup on this leg
   * always goes through enter() and the ordinary native dispatch. */
  get needsRestore() {
    return !!this.resume && !this.closed && !this.entry && this.visible?.() === true;
  }

  restore(pin: unknown, plan: string | undefined, rows: unknown, history: unknown) {
    if (!this.needsRestore || !this.resume) return;
    const prior = restoreSearch(this.resume, this.plan.name, pin, plan, rows, history);
    if (!prior) return;
    this.entry = prior.entry;
    this.search = prior.run;
  }

  bind(scope: object, visible: () => boolean) {
    if (!this.closed && visible()) {
      this.visible = visible;
      scopes.set(scope, this);
    } else {
      this.close();
    }
  }

  enter(name: string, id: string, nativeKey: string | undefined, args: unknown) {
    if (this.closed || name !== this.plan.name) return;
    if (this.entry || !nativeKey || !id || id.length > 256) return this.close();
    const argument = this.plan.target && scalar(args, this.plan.target.argument);
    this.entry = { id, nativeKey, argument };
    if (this.plan.searches) this.search = new SearchRun(name, id, nativeKey, args);
  }

  private current(name: string, id: string, nativeKey: string | undefined) {
    const call = this.entry;
    if (!this.closed && name === this.plan.name && call?.id === id && call.nativeKey === nativeKey)
      return call;
    return;
  }

  returned(name: string, id: string, nativeKey: string | undefined, result: unknown) {
    const call = this.current(name, id, nativeKey);
    if (call && this.plan.fact) {
      const original = originalFact(this.plan.fact, result);
      if (original) {
        call.returned = original.entity;
        call.factBody = bodyDigest(original.body);
      }
      return;
    }
    if (call && this.plan.target)
      call.returned = scalar(fieldBody(structured(result), true), this.plan.target.field);
  }

  beforeResultHooks(name: string, id: string, nativeKey: string | undefined, content: unknown) {
    const call = this.current(name, id, nativeKey);
    if (call && this.plan.fact) {
      // Confirm the framework actually projected the original declaration.
      // A lookalike replacement before or after this boundary cannot qualify.
      try {
        const projected = copyJson(content, 128 * 1024, true);
        if (!call.factBody || call.factBody !== bodyDigest(JSON.stringify(projected)))
          return this.close();
        call.beforeHooks = selectFields(this.plan, projected);
      } catch {
        this.close();
      }
      return;
    }
    if (call && !this.plan.hostRead) call.beforeHooks = selectFields(this.plan, content);
  }

  settle(
    name: string,
    id: string,
    nativeKey: string | undefined,
    content: string,
    rewritten: boolean,
  ) {
    const call = this.current(name, id, nativeKey);
    if (!call) return;
    if (call.body) return this.close();
    call.body = bodyDigest(content);
    call.rewritten = rewritten;
  }

  /** Capture the committed body after the library has added period notes.
   * This includes both normal dispatch and a lookup approved on resume. */
  pinSearch(message: LLMMessage, rows: unknown, plan: string | undefined, proposed: unknown) {
    if (
      !this.search ||
      !this.plan.hostRead ||
      !this.visible?.() ||
      message.role !== 'tool' ||
      message.toolName !== this.plan.name ||
      message.toolCallId !== this.entry?.id ||
      readCallOccurrenceKey(message) !== this.entry?.nativeKey
    )
      return;
    return this.search.pin(rows, bodyDigest(toolBytesOf(message)), plan, proposed);
  }

  matchesHostRead(id: string, needsSearch: boolean) {
    if (!this.plan.hostRead || !this.visible?.()) return false;
    if (this.entry || needsSearch || !this.resume) return this.entry?.id === id;
    // No search was restored. Retain the direct reading's occurrence only
    // for the final grant check. It cannot stand in for a native entry.
    this.directId = id;
    return true;
  }

  resetRequest() {
    this.snapshot = undefined;
  }

  acceptRequest(
    committed: readonly LLMMessage[],
    wire: readonly LLMMessage[],
    positions?: readonly (number | undefined)[],
  ) {
    if (this.plan.hostRead || !this.entry || !this.visible?.()) return;
    try {
      this.snapshot = project(this.plan, this.entry, committed, wire, positions);
    } catch {
      this.resetRequest();
    }
  }

  attach(calls: AnswerToolCallsView, config: ResolvedAnswerValidation) {
    if (this.plan === projectionOf(config.validate) && !this.closed) views.set(calls, this);
  }

  read(id: string) {
    if (id === this.entry?.id && this.visible?.()) return this.snapshot;
    return;
  }

  /** Retire a grant lost while the other validators or evidence readers finished. */
  finish(calls: AnswerToolCallsView): boolean {
    const attached = views.get(calls) === this;
    views.delete(calls);
    const id = this.entry?.id ?? this.directId;
    try {
      return (
        attached &&
        id !== undefined &&
        (this.plan.hostRead
          ? calls.calls.some(
              (call) => call.name === this.plan.name && call.callId === id && call.outcome === 'ok',
            )
          : this.snapshot !== undefined) &&
        this.plan.allowed() === true &&
        this.plan.allowed(id) === true &&
        this.visible?.() === true
      );
    } catch {
      return false;
    } finally {
      this.close();
    }
  }

  close() {
    this.closed = true;
    this.entry = undefined;
    this.directId = undefined;
    this.search = undefined;
    this.snapshot = undefined;
    this.visible = undefined;
  }
}
