import { flowChart } from 'footprintjs';
import { describe, expect, it, vi } from 'vitest';
import { flowchartAsRunner, graph } from '../../../index.js';

const settings = {
  id: 'my-loop',
  name: 'My loop',
  version: '1.0.0',
  flowchart: flowChart<{ message: string }>('Receive', () => {}, 'receive').build(),
  answer: (state: { message: string }) => state.message,
};

describe('flowchartAsRunner input', () => {
  it.each(['id', 'name', 'version'])('requires a nonblank %s', (key) => {
    expect(() => flowchartAsRunner({ ...settings, [key]: '  ' })).toThrow(key);
  });

  it('requires a chart and a selector for plain JavaScript callers too', () => {
    // @ts-expect-error test the JavaScript boundary
    expect(() => flowchartAsRunner({ ...settings, flowchart: undefined })).toThrow('flowchart');
    // @ts-expect-error test the JavaScript boundary
    expect(() => flowchartAsRunner({ ...settings, answer: undefined })).toThrow('answer');
  });

  it('uses the correct input for each run and preserves whitespace', async () => {
    const runner = flowchartAsRunner(settings);
    expect(await runner.run({ message: ' first ' })).toBe(' first ');
    expect(await runner.run('again')).toBe('again');
  });

  it('checks a message before entering the supplied chart, including through graph', async () => {
    const step = vi.fn(() => {});
    const runner = flowchartAsRunner({
      ...settings,
      flowchart: flowChart<{ message: string }>('Receive', step, 'receive').build(),
    });
    await expect(runner.run('   ')).rejects.toThrow(/message/);
    const parent = graph({ nodes: [{ id: 'mine', runner }], edges: [] });
    await expect(parent.run({ message: '  ' })).rejects.toThrow(/message/);
    expect(step).not.toHaveBeenCalled();
  });
});
