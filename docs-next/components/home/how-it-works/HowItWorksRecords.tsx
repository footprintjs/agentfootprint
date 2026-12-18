/*
 * Client code on purpose, reached only through HowItWorksFilm's client module (which re-exports it, so the page keeps
 * one client module and its stylesheet order): the page already sends the five runs to the film, and React sends an
 * object passed to two client components once. As a server component this section's rows went out a second time,
 * rendered, in the page's flight data beside its HTML. What needs more code than the rows (the link, each run's held
 * sentence) comes from the page as text, so this adds little to the page's script.
 */
import { FROM_WORDS, RUN_LABEL, STANDING_WORDS, checksOwn } from './copy';
import { RUN_IDS, type HowItWorksData, type HowRun, type RunId } from './types';

function value(fields: HowRun['entries'][number]['fields'], points?: string) {
  if (points) return `points at ${points}`;
  return fields.map(([k, v]) => `${k}: ${v}`).join(' · ');
}

function Run({ run, open, held }: { readonly run: HowRun; readonly open: boolean; readonly held: string }) {
  const standing = STANDING_WORDS[run.standing] ?? run.standing;
  return (
    <details className="hw-run" open={open}>
      <summary>
        <b>{run.id}</b> {RUN_LABEL[run.id]}
        <span className="hw-standing" data-standing={run.standing}>
          {run.withheld ? 'Withheld · ' : ''}
          {standing}
        </span>
      </summary>
      <dl className="hw-facts">
        <dt>The tool</dt>
        <dd>
          {run.tool.kind}: <code>{run.tool.text}</code>
        </dd>
        <dt>The model wrote</dt>
        <dd>
          <code>{run.answer.text}</code>
          {run.answer.heldBack ? ' (held back from the stream until the checks finished)' : null}
        </dd>
        <dt>The caller got</dt>
        <dd>
          <code className="hw-pre">{run.delivered}</code>
        </dd>
      </dl>
      <div className="hw-table-wrap" tabIndex={0} role="region" aria-label={`Record of run ${run.id}`}>
        <table className="hw-table">
          <caption>The record, in write order</caption>
          <thead>
            <tr>
              <th scope="col">Entry</th>
              <th scope="col">Written by</th>
              <th scope="col">From</th>
              <th scope="col">Value</th>
              <th scope="col">Check reads it</th>
            </tr>
          </thead>
          <tbody>
            {run.entries.map((entry) => (
              <tr key={entry.id} data-from={entry.from}>
                <th scope="row">
                  <code>{entry.id}</code>
                </th>
                <td>
                  <code>{entry.log === 'final' ? `Final › ${entry.stage}` : entry.stage}</code>
                </td>
                <td>{FROM_WORDS[entry.from]}</td>
                <td>
                  <code>{value(entry.fields, entry.points)}</code>
                </td>
                <td>{entry.read ? 'yes' : checksOwn(entry) ? 'no: its own decision' : 'no'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hw-small">
        The check also reads {run.flags.map(([k, v], i) => (
          <span key={k}>
            {i ? ', ' : ''}
            <code>{k}</code> = <code>{v}</code>
          </span>
        ))}
        .
      </p>
      {held ? <p className="hw-small">{held}</p> : null}
      {run.plan ? (
        <div className="hw-table-wrap" tabIndex={0} role="region" aria-label={`Field plan of run ${run.id}`}>
          <table className="hw-table">
            <caption>
              Your app’s plan, mode <code>{run.plan.mode}</code>
            </caption>
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Kind</th>
                <th scope="col">Algorithm</th>
                <th scope="col">Decision</th>
              </tr>
            </thead>
            <tbody>
              {run.plan.fields.map((field) => (
                <tr key={field.key}>
                  <th scope="row">
                    <code>{field.key}</code>
                  </th>
                  <td>{field.kind}</td>
                  <td>
                    <code>{field.algorithm}</code>
                  </td>
                  <td>
                    <code>
                      {field.decision} · {field.reason}
                    </code>
                  </td>
                </tr>
              ))}
              <tr>
                <th scope="row">your check</th>
                <td>app</td>
                <td colSpan={2}>
                  <code>{run.plan.appCheck}</code>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      ) : null}
      <h4>
        Standing: {standing} <code>{run.standing}</code>
      </h4>
      <ul className="hw-list">
        {run.reasons.map((reason) => (
          <li key={reason.reason}>
            <code>{reason.reason}</code> → <code>{reason.entry}</code> at <code>{reason.path}</code>
          </li>
        ))}
        {run.support ? (
          <li>
            Rests on <code>{run.support}</code>: your app’s check passed in enforce mode.
          </li>
        ) : null}
        <li>
          Checks that ran:{' '}
          {run.checks.map((check, i) => (
            <span key={check.check}>
              {i ? ', ' : ''}
              <code>{check.check}</code> {check.ran} of {check.of}
            </span>
          ))}
        </li>
        <li>
          {run.liveStanding
            ? `The live run gave ${run.liveStanding}; the saved recording, read later, gives ${run.standing}.`
            : `The live run gave no standing because the answer was withheld; the saved recording, read later, gives ${run.standing}.`}
        </li>
      </ul>
      <h4>Explain this answer</h4>
      <dl className="hw-account">
        {run.account.map((row) => (
          <div key={row.id}>
            <dt>{row.heading}</dt>
            {row.lines.map((line, i) => (
              <dd key={i} className={line.item ? 'is-item' : undefined} data-status={line.status}>
                {line.text} <span className="hw-voucher">{line.source}</span>
              </dd>
            ))}
          </div>
        ))}
      </dl>
    </details>
  );
}

/** Every value the film draws, as plain text: for reading, for screen readers, and without scripts. */
export function HowItWorksRecords(props: {
  readonly data: HowItWorksData;
  /** Each run's `heldNote`: what its record holds that the lines do not show. */
  readonly held: Readonly<Record<RunId, string>>;
  /** The recorder's source, where the reader can see the runs made. */
  readonly codeHref: string;
}) {
  const { data, held, codeHref } = props;
  return (
    <section className="hw-records" id="hw-records" aria-labelledby="hw-records-title">
      <header>
        <p className="v2-kicker">The five records</p>
        <h2 id="hw-records-title">Every line, as text.</h2>
        <p>
          Recorded with {data.recordedWith} and a scripted mock model, from the question “{data.question}”.
          Every site build runs the five agents again and fails if one value here changed.{' '}
          <a href={codeHref}>See the code that runs them</a>.
        </p>
      </header>
      {RUN_IDS.map((id) => (
        <Run key={id} run={data.runs[id]} open={id === 'c'} held={held[id]} />
      ))}
    </section>
  );
}
