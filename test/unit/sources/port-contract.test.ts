// The port contract suite run against the fixture adapters (plan §8 step 9). The live adapters run the
// same suites in Increment 2.
import { describeGitHubPortContract } from './contract/github-port-contract.ts';
import { describeSlackPortContract } from './contract/slack-port-contract.ts';
import { CH, DAY, LOGIN, ROOT, iso, ref, ts } from './synthetic.ts';
import { makeTestbed } from './testbed.ts';

describeSlackPortContract('fixture adapter', () => {
  const bed = makeTestbed({ historyPageSize: 2, threadPageSize: 2 });
  bed.control.clock.advance(60_000);
  bed.control.timeline.editMessage({ channelId: CH.alpha, id: ref(ROOT.recent + 30), text: 'Agreed, edited.' });
  bed.control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(ROOT.lone) });
  bed.control.timeline.postMessage({ channelId: CH.alpha, id: ref(-60), user: 'U0TUSER02', text: 'delete me', threadRoot: ref(ROOT.edited) });
  bed.control.timeline.deleteMessage({ channelId: CH.alpha, id: ref(-60) });
  return {
    port: bed.slack,
    channel: { id: CH.alpha, name: 'alpha', range: { oldest: ts(-60 * DAY), latest: ts(0) }, minRoots: 5 },
    thread: { rootTs: ts(ROOT.recent), replyCount: 2, reactedTs: ts(ROOT.recent) },
    edited: { rootTs: ts(ROOT.recent), ts: ts(ROOT.recent + 30) },
    deletedLoneRootTs: ts(ROOT.lone),
    deletedReply: { rootTs: ts(ROOT.edited), replyTs: ts(-60) },
    unreadableChannelId: CH.missing,
  };
});

describeGitHubPortContract('fixture adapter', () => {
  const bed = makeTestbed();
  return {
    port: bed.github,
    since: iso(-10 * DAY),
    pull: { number: 10, changedPath: 'web/widget.ts' },
    missingPull: 99,
    existingPath: 'web/widget.ts',
    missingPath: 'web/missing.ts',
    assignee: LOGIN.one,
  };
});
