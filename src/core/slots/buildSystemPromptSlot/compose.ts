import type { TypedScope } from 'footprintjs';
import { INJECTION_KEYS } from '../../../lib/conventions.js';
import type { InjectionRecord } from '../../../recorders/core/types.js';
import { COMPOSITION_KEYS } from '../../../recorders/core/types.js';
// Writes the context recorder derives its events from — relayed under a policy.
import { setEventSource } from '../../../redaction/runRedaction.js';
import type { ActiveInjection } from '../../../injection-engine/types.js';
import { systemSkillBody } from '../../../injection-engine/skillContext.js';
import { retainSystemSkillRecords } from '../../agent/skillContext/systemBodies.js';
import { composeSlot, fnv1a, formatOverflowWarning, slotOverflow, truncate } from '../helpers.js';

import type {
  SystemPromptSlotArgs,
  SystemPromptSlotConfig,
  SystemPromptSubflowState,
} from './types.js';

/** The `sourceId` on the system piece `RunConfig.appendedInstructions` writes. */
export const APPENDED_INSTRUCTIONS_ID = 'appendedInstructions';

export function createComposeStage(config: SystemPromptSlotConfig) {
  const budgetCap = config.budgetCap ?? 4000;
  const reasonSource = config.reason ?? 'static system prompt';
  const promptSource = config.prompt;
  // Dedup latch for the human-facing overflow warning (see buildToolsSlot).
  let warnedOverflow = false;

  return async (scope: TypedScope<SystemPromptSubflowState>) => {
    const args = scope.$getArgs<SystemPromptSlotArgs>();
    const resolved = typeof promptSource === 'function' ? await promptSource(args) : promptSource;
    const reason = typeof reasonSource === 'function' ? reasonSource(args) : reasonSource;

    const injections: InjectionRecord[] = [];

    // Base prompt — `source: 'base'`. Configured at build time via
    // Agent.create({...}).system('...') OR LLMCall config. Baseline
    // LLM API flow, not context engineering. The InjectionEngine
    // subflow (mounted before this one) writes activeInjections[]
    // to scope; this slot reads them and appends Injection-derived
    // InjectionRecords below.
    if (resolved && resolved.length > 0) {
      injections.push({
        contentSummary: truncate(resolved, 80),
        contentHash: fnv1a(`sp:${resolved}`),
        slot: 'system-prompt',
        source: 'base',
        reason,
        rawContent: resolved,
      });
    }

    // Active Injections targeting the system-prompt slot — the
    // InjectionEngine subflow (mounted before this slot) wrote
    // `activeInjections` to scope. We filter by `inject.systemPrompt`
    // and append one InjectionRecord per active injection, tagged
    // with the Injection's `flavor` (skill / steering / instructions /
    // fact / etc.). ContextRecorder picks up zero-change.
    const activeInjections =
      (scope.$getValue('activeInjections') as readonly ActiveInjection[] | undefined) ?? [];
    for (const inj of activeInjections) {
      // Block C — a skill with 'tool-only' delivers via read_skill. Other
      // modes keep the system copy: 'both' intentionally uses both channels.
      const promptContent = inj.flavor === 'skill' ? systemSkillBody(inj) : inj.inject.systemPrompt;
      if (!promptContent) continue;
      injections.push({
        contentSummary: truncate(promptContent, 80),
        contentHash: fnv1a(`sp:${inj.flavor}:${inj.id}:${promptContent}`),
        slot: 'system-prompt',
        source: inj.flavor,
        sourceId: inj.id,
        reason: inj.description ?? `${inj.flavor} '${inj.id}' active`,
        rawContent: promptContent,
        // Retrieval provenance (8.8.0) — present only when a retrieval
        // produced this injection. These are the payload's declared
        // `retrievalScore` / `rankPosition` / `threshold`, written for
        // the first time; before the recall was split per chunk there
        // was no single score a record could honestly carry.
        ...(inj.retrieval !== undefined && {
          retrievalScore: inj.retrieval.score,
          rankPosition: inj.retrieval.rank,
          ...(inj.retrieval.threshold !== undefined && { threshold: inj.retrieval.threshold }),
        }),
      });
    }

    if (config.listedSkillIds !== undefined) {
      const prior = scope.$getValue('priorSystemSkillBodies') as
        | readonly InjectionRecord[]
        | undefined;
      if (prior && prior.length > 0) {
        retainSystemSkillRecords(
          injections,
          prior,
          activeInjections,
          config.listedSkillIds,
          (scope.$getValue('hiddenSkillIds') as readonly string[] | undefined) ?? [],
        );
      }
    }
    // Run and resume text follow every injected piece, in that order, so the
    // text in front of it is the same from run to run and stays cached. It
    // is base text the app wrote (`source: 'base'`), told apart from the
    // base prompt by its `sourceId` — the cache mount reads that name and
    // keeps it out of the cross-run prefix (`mountInput.ts · systemSourcesOf`).
    for (const [sourceId, appended, reason] of [
      [
        APPENDED_INSTRUCTIONS_ID,
        args.appendedInstructions,
        'Agent.configure() appendedInstructions',
      ],
      [
        'resumeAppendedInstructions',
        args.resumeAppendedInstructions,
        'Agent.resume() appendedInstructions',
      ],
    ] as const) {
      if (!appended) continue;
      injections.push({
        contentSummary: truncate(appended, 80),
        contentHash: fnv1a(`sp:${sourceId}:${appended}`),
        slot: 'system-prompt',
        source: 'base',
        sourceId,
        reason,
        rawContent: appended,
      });
    }

    setEventSource(scope, INJECTION_KEYS.SYSTEM_PROMPT, injections);
    const composition = composeSlot('system-prompt', args.iteration ?? 1, injections, budgetCap);
    setEventSource(scope, COMPOSITION_KEYS.SLOT_COMPOSED, composition);

    // Overflow is LOUD — nothing here truncates (see buildToolsSlot).
    const pressure = slotOverflow(composition);
    if (pressure) {
      setEventSource(scope, COMPOSITION_KEYS.BUDGET_PRESSURE, [pressure]);
      if (!warnedOverflow) {
        warnedOverflow = true;
        console.warn(
          formatOverflowWarning({
            pressure,
            itemCount: injections.length,
            itemNoun: 'prompt fragment',
            contentNoun: 'fragments',
            remedy: 'Raise contextBudget.systemPrompt on the agent, or shorten the system prompt.',
          }),
        );
      }
    }
  };
}
