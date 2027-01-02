import type { RunnerOutcomePayload } from '../../../events/types.js';
import { ownData, readOwnList } from '../../../lib/boundedJson.js';
import { isPlaceholder } from '../../../redaction/marker.js';
import { SERVED_PLACEHOLDER } from '../../../redaction/placeholder.js';
import { text, type OuterEvidence } from './evidence.js';

type Model = NonNullable<RunnerOutcomePayload['models']>[number];

/** Keep only the fields declared by the model vocabulary, in mount order. */
export function readModel(value: unknown): Model {
  const { model, provider, modelOverrides } = ownData(value);
  if (!text(model) || (provider !== undefined && !text(provider))) {
    throw new TypeError('Invalid configured model');
  }
  const named = { model, ...(provider !== undefined && { provider }) };
  if (modelOverrides === undefined) return named;
  const list = readOwnList(modelOverrides, 100_000);
  if (!list || list.unread || !list.entries.every(text))
    throw new TypeError('Invalid model overrides');
  return { ...named, modelOverrides: list.entries };
}

/** A policy may also withhold chart identifiers, so never recover them from meta. */
export function withheld(status: RunnerOutcomePayload['status']): RunnerOutcomePayload {
  return { schemaVersion: 1, status, chart: { id: SERVED_PLACEHOLDER }, redacted: true };
}

export function readOutcome(evidence: OuterEvidence): RunnerOutcomePayload | undefined {
  const { schemaVersion, status, question, answer, chart, models, redacted } = ownData(
    evidence.outcome,
  );
  if (
    schemaVersion !== 1 ||
    (status !== 'completed' && status !== 'paused' && status !== 'failed')
  ) {
    return undefined;
  }
  if (!evidence.complete && status === 'completed') return undefined;
  if (
    redacted === true ||
    (evidence.underPolicy && [question, answer, chart, models].some(isPlaceholder))
  ) {
    return withheld(status);
  }
  if (
    redacted !== undefined ||
    (question !== undefined && typeof question !== 'string') ||
    (answer !== undefined && (status !== 'completed' || !text(answer)))
  )
    return undefined;
  const { id, name, version, digest } = ownData(chart);
  if (evidence.underPolicy && [id, name, version, digest].some(isPlaceholder))
    return withheld(status);
  if (!text(id) || !text(name) || !text(version)) return undefined;
  if (
    digest === undefined
      ? status !== 'failed'
      : typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)
  ) {
    return undefined;
  }
  const list = readOwnList(models, 100_000);
  if (models !== undefined && (!list || list.unread)) return undefined;
  const configured = list?.entries.map(readModel);
  return {
    schemaVersion,
    status,
    chart: { id, name, version, ...(typeof digest === 'string' && { digest }) },
    ...(question !== undefined && { question }),
    ...(answer !== undefined && { answer }),
    ...(configured && { models: configured }),
  };
}
