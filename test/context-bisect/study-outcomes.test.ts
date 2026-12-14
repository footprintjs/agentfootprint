import { describe, it, expect, vi } from 'vitest';
import {
  createAblationStudy,
  type OutcomeStudyOptions,
  type StudyComparison,
} from '../../src/doors/observe.js';

const privateText = 'raw-answer-marker';
const scope = () => ({
  scenario: 'test',
  authorization: 'local',
  request: 'request',
  adapter: 'offline',
  model: 'm',
  settings: 'default',
  generation: '1',
});
const options: OutcomeStudyOptions = {
  mode: 'outcome',
  scope,
  codes: ['blue.a', 'blue.b', 'red'],
  runner: async (specs, { rep }) => ({
    outcome: specs.length ? 'red' : rep === 1 ? 'blue.b' : 'blue.a',
  }),
};
const input: StudyComparison = {
  specs: [{ kind: 'memory', excludeMemoryIds: ['one'] }],
  reference: 'blue.a',
  samples: 3,
  answerChanged: 'exact',
};

describe('categorical studies', () => {
  it('scores two decisions from the same six observations with independent control verdicts', async () => {
    const embed = vi.fn(() => {
      throw new Error(privateText);
    });
    const read = vi.fn(() => {
      throw new Error(privateText);
    });
    const runner = vi.fn<OutcomeStudyOptions['runner']>(async (specs, run) => {
      expect(run.seed).toBe(run.rep);
      const { outcome } = await options.runner(specs, run);
      return {
        outcome,
        get output(): string {
          return read();
        },
        privateText,
      };
    });
    const config = { ...options, runner, embedder: { embed } };
    const study = createAblationStudy(config);
    const seen: string[][] = [[], []];
    const scored = await study.compare({
      ...input,
      answerChanged: {
        family: (a, b) => {
          seen[0].push(b);
          return a.split('.')[0] !== b.split('.')[0];
        },
        identity: async (a, b) => {
          seen[1].push(b);
          return a !== b;
        },
      },
    });
    expect(seen[0]).toEqual(['blue.a', 'blue.b', 'blue.a', 'red', 'red', 'red']);
    expect(seen[1]).toEqual(seen[0]);
    expect(scored).toEqual([
      {
        name: 'family',
        baseline: { samples: 3, flips: 0 },
        baselineStable: true,
        removal: { samples: 3, flips: 3 },
        verdict: 'confirmed',
      },
      {
        name: 'identity',
        baseline: { samples: 3, flips: 1 },
        baselineStable: false,
        removal: { samples: 3, flips: 3 },
        verdict: 'inconclusive',
      },
    ]);
    expect(study).not.toHaveProperty('runner');
    expect((await study.compare(input))[0].verdict).toBe('inconclusive');
    expect(study.counts()).toEqual({ logicalRequests: 12, executions: 6, cacheHits: 6 });
    expect(runner).toHaveBeenCalledTimes(6);
    expect(read).not.toHaveBeenCalled();
    expect(embed).not.toHaveBeenCalled();
    expect(JSON.stringify({ study, scored })).not.toMatch(
      /answer-marker|reference|answers|blue|"red"|similarity|nullBand/,
    );
  });

  it('pins the selected mode and answers from only the approved code list', async () => {
    let reads = 0;
    const result = vi.fn(() => {
      throw new Error(privateText);
    });
    const study = createAblationStudy({
      ...options,
      get mode(): 'outcome' {
        reads++;
        return 'outcome';
      },
      runner: async () => ({
        outcome: 'blue.a',
        get output(): string {
          return result();
        },
      }),
    });
    expect((await study.compare(input))[0].verdict).toBe('not-confirmed');
    expect(reads).toBe(1);
    expect(result).not.toHaveBeenCalled();
  });

  it.each([
    [0, 'not-confirmed'],
    [1, 'inconclusive'],
    [2, 'confirmed'],
  ] as const)('reports %i of three on stable controls', async (n, verdict) => {
    const study = createAblationStudy({
      ...options,
      runner: async (specs, { rep }) => ({
        output: privateText,
        outcome: specs.length && rep < n ? 'red' : 'blue.a',
      }),
    });
    const result = await study.compare(input);
    expect(result[0]).toMatchObject({ baselineStable: true, removal: { flips: n }, verdict });
    expect(JSON.stringify(result)).not.toContain(privateText);
  });

  it('refuses free-form argument overrides before admission and exposes only the fixed error', async () => {
    const beforeRun = vi.fn(() => true);
    const runner = vi.fn(options.runner);
    const study = createAblationStudy({ ...options, beforeRun, runner });
    const comparison = study.compare({
      ...input,
      specs: [{ kind: 'arg', source: 'x', note: privateText }],
    });
    await expect(comparison).rejects.toThrow(/^Outcome comparison unavailable\.$/);
    await expect(comparison).rejects.not.toHaveProperty('cause');
    expect(beforeRun).not.toHaveBeenCalled();
    expect(runner).not.toHaveBeenCalled();
    expect(study.counts()).toEqual({ logicalRequests: 0, executions: 0, cacheHits: 0 });
  });

  it('rejects undeclared outcomes without caching the bad repetition, and sanitizes thrown errors', async () => {
    let calls = 0;
    const study = createAblationStudy({
      ...options,
      runner: async () => {
        if (++calls === 1) throw new Error(privateText);
        return { output: privateText, outcome: calls === 2 ? privateText : 'blue.a' };
      },
    });
    for (const trial of [
      { ...input, reference: privateText },
      { ...input, specs: [{ kind: 'arg' as const, source: 'x', note: privateText }] },
      input,
      input,
      {
        ...input,
        answerChanged: {
          broken: () => {
            throw new Error(privateText);
          },
        },
      },
    ]) {
      const caught = await study.compare(trial).catch((error: Error) => error);
      expect(caught).toBeInstanceOf(Error);
      expect(String(caught)).toBe('Error: Outcome comparison unavailable.');
      expect(caught).not.toHaveProperty('cause');
      expect(JSON.stringify(caught)).not.toContain(privateText);
    }
    expect((await study.compare(input))[0].verdict).toBe('not-confirmed');
    expect(study.counts()).toEqual({ logicalRequests: 14, executions: 8, cacheHits: 6 });
  });
});
