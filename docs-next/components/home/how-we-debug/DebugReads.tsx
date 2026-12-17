import Link from 'next/link';
import { BADGE } from '../clay/words';
import { MORE, captions } from './copy';
import type { DebugChapter } from './timeline';
import type { DebugWalk, Read } from './types';

/** The calls the walk made, as code. The calls come from walk.json; the lines around them are how the generator makes them. */
function code(walk: DebugWalk): string {
  return [
    "import { servedAt } from 'agentfootprint';",
    "import { accountForAnswer, callTraceTool, recordRun, traceToolpack } from 'agentfootprint/observe';",
    '',
    '// Saved while the agent ran, then read back from JSON. Nothing below calls a model.',
    'const recording = JSON.parse(savedJson);',
    'const tools = traceToolpack({ snapshot: recording.snapshot, events: recording.events });',
    '',
    ...[walk.who, walk.born, walk.find, walk.tool].map((read) => `await callTraceTool(tools, '${read.tool}', ${read.call.slice(read.tool.length + 1, -1)});`),
    `${walk.saw.call}; // what the model saw on that call`,
    `${walk.account.call}; // "Explain this answer"`,
  ].join('\n');
}

function Step({ n, title, read }: { readonly n: string; readonly title: string; readonly read: Read }) {
  return (
    <details className="hw-run" open>
      <summary>
        <b>{n}</b> {title}
      </summary>
      <p className="hw-small">
        <code>{read.call}</code>
      </p>
      {read.trimmed ? <p className="hw-small">{read.trimmed}</p> : null}
      <pre className="db-out" tabIndex={0}>
        <code>{read.output}</code>
      </pre>
    </details>
  );
}

/** Below the film: every read and what it gave back, and the record it read. For developers, and for anyone without WebGL. */
export function DebugReads({ walk }: { readonly walk: DebugWalk }) {
  const caps = captions(walk);
  /* Numbered as the film's stops; the search for the words beside stop 4 shares its number. */
  const steps: readonly [string, DebugChapter, Read][] = [
    ['2', 'who', walk.who],
    ['3', 'saw', walk.saw],
    ['4', 'born', walk.born],
    ['4', 'born', walk.find],
    ['5', 'tool', walk.tool],
    ['6', 'explain', walk.account],
  ];
  return (
    <section className="hw-records db-reads" id="db-reads" aria-labelledby="db-reads-title">
      <header>
        <p className="v2-kicker">Every read, as text</p>
        <h2 id="db-reads-title">The calls, and what they gave back.</h2>
        <p>
          The run was recorded with {walk.recordedWith}, saved, and read back from JSON before any read. Every call
          below only reads that saving: no model is called and nothing runs again. Each output is shown whole unless it
          says it is trimmed. Values that change from run to run (the run’s id, a call’s hash, how long it took) are as
          this run left them.
        </p>
      </header>
      <pre className="sc-code db-code" tabIndex={0}>
        <code>{code(walk)}</code>
      </pre>
      <div className="hw-table-wrap" tabIndex={0} role="region" aria-label="The saved record's lines">
        <table className="hw-table">
          <caption>The lines the walk reads, in write order</caption>
          <thead>
            <tr>
              <th scope="col">Entry</th>
              <th scope="col">Written by</th>
              <th scope="col">From</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {walk.board.map((line) => (
              <tr key={line.id} data-from={line.from}>
                <th scope="row">
                  <code>{line.id}</code>
                </th>
                <td>
                  <code>{line.runtimeStageId}</code>
                </td>
                <td>{BADGE[line.from]}</td>
                <td>
                  <code>{line.value}</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {steps.map(([n, id, read]) => (
        <Step key={read.tool} n={n} title={read.tool === 'find_in_trace' ? `Every place “${walk.find.query}” was written` : caps[id].h} read={read} />
      ))}
      <h3 className="db-h3">When you need more: these are not pure reads</h3>
      <ul className="hw-list">
        {MORE.map((more) => (
          <li key={more.name}>
            <Link href={more.href} prefetch={false}>
              <code>{more.name}</code>
            </Link>{' '}
            — {more.plain.toLowerCase()}: {more.marks.join(', ')}.
          </li>
        ))}
      </ul>
    </section>
  );
}
