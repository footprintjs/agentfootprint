import type { RunnerOutcomePayload } from '../../../events/types.js';
import { ownData, readOwnList } from '../../../lib/boundedJson.js';
import { isPlaceholder } from '../../../redaction/marker.js';
import { withheldOutcome } from '../../../redaction/withheldOutcome.js';
import { text, type OuterEvidence } from './evidence.js';

type Model = NonNullable<RunnerOutcomePayload['models']>[number];

/** Keep only the fields declared by the model vocabulary, in mount order. */
export function readModel(value: unknown, root = false): Model {
  const at = root ? '.' : ownData(value).at;
  const { model, provider, modelOverrides } = ownData(value);
  if (!text(at) || !text(model) || (provider !== undefined && !text(provider))) {
    throw new TypeError('Invalid configured model');
  }
  const named = { at, model, ...(provider !== undefined && { provider }) };
  if (modelOverrides === undefined) return named;
  const list = readOwnList(modelOverrides, 100_000);
  if (!list || list.unread || !list.entries.every(text))
    throw new TypeError('Invalid model overrides');
  return { ...named, modelOverrides: list.entries };
}

export function readOutcome(evidence: OuterEvidence): RunnerOutcomePayload | undefined {
  const {
    schemaVersion,
    status,
    durationMs,
    question,
    answer,
    ownAnswer,
    noAnswer,
    chart,
    models,
    redacted,
  } = ownData(evidence.outcome);
  if (schemaVersion !== 1 || (status !== 'completed' && status !== 'paused' && status !== 'failed'))
    return undefined;
  if (!evidence.complete && status === 'completed') return undefined;
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0)
    return undefined;
  if (
    noAnswer !== undefined &&
    (status !== 'completed' ||
      answer !== undefined ||
      (noAnswer !== 'several-ends' && noAnswer !== 'not-text'))
  )
    return undefined;
  const { id, name, version, digest, digestOf } = ownData(chart);
  if (
    redacted === true ||
    (evidence.underPolicy &&
      [question, answer, ownAnswer, chart, models, id, name, version, digest, digestOf].some(
        isPlaceholder,
      ))
  )
    return withheldOutcome(status, durationMs, noAnswer);
  if (redacted !== undefined || (question !== undefined && typeof question !== 'string'))
    return undefined;
  if (
    answer === undefined
      ? status === 'completed' && !noAnswer
      : status !== 'completed' || !text(answer)
  )
    return undefined;
  if (
    ownAnswer !== undefined &&
    (!text(ownAnswer) || !text(answer) || ownAnswer === answer || !answer.startsWith(ownAnswer))
  )
    return undefined;
  if (!text(id) || !text(name) || !text(version)) return undefined;
  if (
    digest === undefined
      ? status !== 'failed' || digestOf !== undefined
      : !text(digestOf) || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)
  )
    return undefined;
  const list = readOwnList(models, 100_000);
  if (!list || list.unread) return undefined;
  const configured = list.entries.map((value) => readModel(value));
  if (
    evidence.underPolicy &&
    configured.some((row) =>
      [row.at, row.provider, row.model, ...(row.modelOverrides ?? [])].some(isPlaceholder),
    )
  )
    return withheldOutcome(status, durationMs, noAnswer);
  return {
    schemaVersion,
    status,
    durationMs,
    chart: {
      id,
      name,
      version,
      ...(typeof digest === 'string' && text(digestOf) && { digest, digestOf }),
    },
    ...(question !== undefined && { question }),
    ...(typeof answer === 'string' && { answer }),
    ...(ownAnswer !== undefined && { ownAnswer }),
    ...(noAnswer !== undefined && { noAnswer }),
    models: configured,
  };
}
