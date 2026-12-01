import type { ServedClock } from '../../agent/arguments/serve.js';
import type { ReaderWindows } from '../../../time/bind.js';
import type { ToolsSlotConfig } from './types.js';

/**
 * The inputs layer's wire decoration (`agent/arguments/serve/schema.ts` · `rulesOnWire`) and the time
 * layer's late line (`timeWindowsLine` + `timeLimitsLine`, composed by `timeLine`), from the one
 * module loaded under the arm.
 */
export type RulesOnWire = Pick<
  typeof import('../../agent/arguments/serve.js'),
  'rulesOnWire' | 'timeWindowsLine' | 'timeLimitsLine' | 'timeLine' | 'clockSentence'
>;

export function loadWireRules(
  config: ToolsSlotConfig,
  args: { timeWindows?: ReaderWindows; timeClock?: ServedClock },
): Promise<RulesOnWire> | undefined {
  // ── THE INPUTS LAYER'S DECORATION (honesty layer 2) — loaded through
  // `import()` only when the layer is armed (the optional-family law, the
  // tool-choice tail's own precedent below); an unarmed slot commits
  // synchronously, exactly as it always did. The same module composes the
  // time line, so under `.time()` without the inputs layer it loads only on
  // a turn that crosses windows to serve (the app's control window, G14).
  const servesTime =
    config.timeWindows !== undefined &&
    (args.timeWindows !== undefined || args.timeClock !== undefined);
  return config.inputsLayer === true || servesTime
    ? import('../../agent/arguments/serve.js').then((m) => ({
        rulesOnWire: m.rulesOnWire,
        timeWindowsLine: m.timeWindowsLine,
        timeLimitsLine: m.timeLimitsLine,
        timeLine: m.timeLine,
        clockSentence: m.clockSentence,
      }))
    : undefined;
}
