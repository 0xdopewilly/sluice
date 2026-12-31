import { PageHead } from '../shell';
import { RollBtn } from '../motion';
import { go } from '../site';

export function NotFoundPage() {
  return (
    <>
      <PageHead title="This gate leads nowhere." sub="There is no page at this address. Your vault and your keys are not affected." />
      <div className="lost"><RollBtn variant="primary" onClick={() => go('/')}>Go home</RollBtn><RollBtn variant="ghost" onClick={() => go('/app')}>Open the console</RollBtn></div>
    </>
  );
}
