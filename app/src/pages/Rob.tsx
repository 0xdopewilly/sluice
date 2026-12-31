import type { ConsoleProps, Log } from '../site';
import { ActivityLog } from '../console/ActivityLog';
import { Arena } from '../console/Arena';
import '../styles/console.css';
import '../styles/console-defense.css';

/* The robbery, on a page of its own. It needs no wallet and no vault, so none of the console is around it. */
export function RobPage({ logs, ...ctx }: Pick<ConsoleProps, 'wallet' | 'account' | 'vault' | 'log' | 'connect'> & { logs: Log[]; toCreate: () => void }) {
  return (
    <section className="console rob">
      <div className="console-inner">
        <main><section className="df"><Arena {...ctx} /></section></main>
        {logs.length > 0 && <ActivityLog logs={logs} />}
      </div>
    </section>
  );
}
