import { remoteRefs, zero } from './git.mjs';
import { openProposal, reviewStamp } from './github.mjs';

/** Neither an observed ref nor a late review can authorize a write. */
export function releaseReadback(ctx, plan, acknowledged) {
  if (!acknowledged) {
    try {
      const { main, old: head } = remoteRefs();
      console.log(
        'Read-only release readback: main ' +
          main +
          ', proposal ref ' +
          head +
          '; acknowledgement is unknown.',
      );
      const pr = head === zero ? null : openProposal(ctx, head);
      if (pr === null || pr.number !== plan.number) {
        console.log('The expected App PR is unavailable on the observed proposal ref.');
      } else {
        console.log('Observed exact App PR #' + pr.number + ' at ' + head + '.');
      }
    } catch {
      console.log(
        'Read-only release readback could not verify the ref and App PR; acknowledgement is unknown.',
      );
    }
    return;
  }

  const { main, old: head } = remoteRefs();
  console.log('Release readback: main ' + main + ', proposal ref ' + head + '.');
  if (main !== plan.base || head !== plan.head) {
    throw new Error(
      'Main or the release head moved after push; leave the exact write for reconciliation',
    );
  }
  const pr = openProposal(ctx, plan.head);
  if (pr?.number !== plan.number) {
    throw new Error(
      'Updated App PR does not match the exact proposal; leave the branch for reconciliation',
    );
  }
  if (reviewStamp(ctx, pr, plan.old) !== plan.review) {
    console.log('Late review state on the superseded head ' + plan.old + ' remains on that head.');
  }
  console.log(
    'Verified exact App PR #' +
      pr.number +
      ' at ' +
      plan.head +
      '; replacement needs fresh exact-head review and CI.',
  );
}
