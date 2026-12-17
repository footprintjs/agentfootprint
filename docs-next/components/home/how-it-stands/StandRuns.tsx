import { BADGE } from '../clay/words';
import { DISPOSITION_WORDS, LEDGER_PLAIN, LEDGER_RUN, RUN_LABEL, STANDING_WORDS, plainLine, plainReason, plainStanding, times } from './copy';
import { STAND_RUN_IDS, type StandData, type StandRun } from './types';

function Run({ run }: { readonly run: StandRun }) {
  return (
    <details className="hw-run" open={run.id === 'shape'}>
      <summary>
        <b>{RUN_LABEL[run.id]}</b>{' '}
        <i className="hw-standing" data-standing={run.standing}>
          {STANDING_WORDS[run.standing] ?? run.standing}
        </i>
      </summary>
      <dl className="hw-facts">
        <dt>Set up with</dt>
        <dd>
          {run.setup.map((line) => (
            <code key={line}>{line} </code>
          ))}
        </dd>
        <dt>The model asked for</dt>
        <dd>
          <code>{run.calls.join(', ')}</code>
        </dd>
        {run.gate ? (
          <>
            <dt>The gate</dt>
            <dd>
              <code>{run.gate.event}</code>:{' '}
              {run.gate.fields.map(([k, v]) => (
                <span key={k}>
                  <code>{k}</code> {v}.{' '}
                </span>
              ))}
            </dd>
            {run.gate.sentBack ? (
              <>
                <dt>Sent back to the model</dt>
                <dd>
                  <pre className="hw-pre">{run.gate.sentBack}</pre>
                </dd>
              </>
            ) : null}
          </>
        ) : null}
        <dt>The weather tool ran</dt>
        <dd>{times(run.toolRan)}</dd>
        <dt>The caller got</dt>
        <dd>{run.delivered === undefined ? 'Nothing yet: the run is paused, waiting on a person.' : <code>{run.delivered}</code>}</dd>
        <dt>Standing</dt>
        <dd>
          {STANDING_WORDS[run.standing] ?? run.standing}: {plainStanding(run)}. <code>{run.standing}</code>
          {run.reasons.map((reason) => (
            <span key={`${reason.reason}-${reason.entry}`}>
              {' '}
              · <code>{reason.reason}</code> ({plainReason(reason.reason, run)}), from <code>{reason.entry}</code>
            </span>
          ))}
        </dd>
        <dt>Explain this answer, “How sure”</dt>
        <dd>{run.howSure.join(' ')}</dd>
      </dl>
      <div className="hw-table-wrap" tabIndex={0} role="region" aria-label={`The record of the run: ${RUN_LABEL[run.id]}`}>
        <table className="hw-table">
          <caption>The record’s lines, in write order</caption>
          <thead>
            <tr>
              <th scope="col">Entry</th>
              <th scope="col">Written by</th>
              <th scope="col">From</th>
              <th scope="col">In plain words</th>
            </tr>
          </thead>
          <tbody>
            {run.board.map((line) => (
              <tr key={line.id} data-from={line.from}>
                <th scope="row">
                  <code>{line.id}</code>
                </th>
                <td>
                  <code>{line.runtimeStageId}</code>
                </td>
                <td>{BADGE[line.from]}</td>
                <td>{plainLine(line, run)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Below the film: every run the film shows, as text, with the ledger the field-check run filed. For anyone without WebGL. */
export function StandRuns({ data }: { readonly data: StandData }) {
  const ledger = data.runs[LEDGER_RUN].ledger;
  return (
    <section className="hw-records st-runs" id="st-runs" aria-labelledby="st-runs-title">
      <header>
        <p className="v2-kicker">Every run, as text</p>
        <h2 id="st-runs-title">Nine runs, one question: “{data.question}”</h2>
        <p>
          Each run was recorded with {data.recordedWith}, saved, and read back from JSON before its standing was worked
          out. The model is scripted (the mock provider); everything else is the library as it ships.
        </p>
      </header>
      {STAND_RUN_IDS.map((id) => (
        <Run key={id} run={data.runs[id]} />
      ))}
      <div className="hw-table-wrap" tabIndex={0} role="region" aria-label="The integrity ledger of the field-check run">
        <table className="hw-table">
          <caption>
            The integrity ledger of the run “{RUN_LABEL[LEDGER_RUN]}”. Each check files one of: {Object.values(DISPOSITION_WORDS).join(', ')}.
          </caption>
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Passed</th>
              <th scope="col">Failed</th>
              <th scope="col">Not applicable</th>
              <th scope="col">Could not run</th>
            </tr>
          </thead>
          <tbody>
            {ledger.map((row) => (
              <tr key={`${row.check}-${row.seam}`}>
                <th scope="row">
                  {LEDGER_PLAIN[row.check] ?? row.check} <code>{row.check}</code> <code>{row.seam}</code>
                </th>
                <td>{row.checked - row.findings}</td>
                <td>{row.findings}</td>
                <td>{row.notApplicable}</td>
                <td>{row.unreachable}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
