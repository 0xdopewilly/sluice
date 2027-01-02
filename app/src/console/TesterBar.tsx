import type { Address } from 'viem';
import { STEPS, tooLate } from '../bounty';
import type { ConsoleTab } from '../site';
import { StepRing } from '../fx/StepRing';
import { when, type useTester } from '../useTester';
import { Remind } from './Remind';
import '../styles/tester-bar.css';

/* Shown on every console screen to somebody who joined the bounty: where they are and what to press next. */
export function TesterBar({ at, account, tab, setTab }: { at: ReturnType<typeof useTester>; account: Address | null; tab: ConsoleTab; setTab: (t: ConsoleTab) => void }) {
  const { progress, next, waiting, finding, trouble } = at;
  const n = progress?.count ?? 0;
  return (
    <div className="tb" role="status">
      <StepRing done={finding !== null ? 0 : n} of={STEPS.length} />
      <div key={next?.id ?? 'end'} className="tb-say">
        {!account ? <><strong>Connect the wallet you test with</strong><span>Then this shows your next step.</span></>
          : finding !== null ? <><strong>Finding your steps, {finding}%</strong><span>{trouble === 'slow' ? 'X Layer is slow to answer. We keep asking, and your steps are safe.' : 'You may have done some of them in another browser. X Layer has them all.'}</span></>
          : !progress ? <strong>Reading your steps</strong>
          : next && tooLate(progress) ? <><strong>The bounty is too close to its end</strong><span>Day 2 would open after the reports close. Your vault works as before.</span></>
          : waiting ? <><strong>Day 1 is done</strong><span>Come back after {when(progress.day2!)}. Keep your password and your Recovery Card. <Remind at={progress.day2!} /></span></>
          : next ? <><strong>Next: {next.title}</strong><span>{next.how}{trouble === 'many' && ' Steps you did in another browser may be missing here.'}</span></>
          : <><strong>All nine steps are done</strong><span>Now tell us what you really think.</span></>}
      </div>
      {next && !waiting && progress && next.tab !== tab && <button type="button" className="primary" onClick={() => setTab(next.tab)}>Take me there</button>}
      <a href="#/bounty">{progress && !next ? 'Write the report' : 'See all steps'}</a>
    </div>
  );
}
