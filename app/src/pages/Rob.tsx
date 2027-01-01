import { useEffect, useState } from 'react';
import { ARENA, type ConsoleProps, type Log } from '../site';
import { ActivityLog } from '../console/ActivityLog';
import { Arena } from '../console/Arena';
import { RobberDoor } from '../fx/RobberDoor';
import { readRobber, saveRobber } from '../robber';
import { seen } from '../count';
import { setGuided } from '../guided';
import '../styles/console.css';
import '../styles/console-defense.css';
import '../styles/robber.css';

/* The robbery, on a page of its own. It needs no wallet and no vault, so none of the console is around it. A new robber meets
   the door first. Somebody who already started goes straight to the game. */
export function RobPage({ logs, ...ctx }: Pick<ConsoleProps, 'wallet' | 'account' | 'vault' | 'log' | 'connect'> & { logs: Log[]; toCreate: () => void }) {
  const [me, setMe] = useState(readRobber), [inside, setInside] = useState(!ARENA || me.in || me.tries > 0 || me.locks > 0 || !!me.tx);
  const enter = () => {
    if (inside) return;
    saveRobber({ ...me, in: true }); setInside(true); seen('/rob/started');
    setTimeout(() => document.querySelector('.hs')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 120);
  };
  // While the door is up, the page title makes room for it on a phone.
  useEffect(() => { const c = document.documentElement.classList; c.toggle('rob-door', !inside); return () => c.remove('rob-door'); }, [inside]);
  return (
    <section className="console rob">
      <div className="console-inner">
        <main>{inside ? <section className="df" key="game"><Arena {...ctx} toCreate={() => { setGuided(true); ctx.toCreate(); }} /></section> : <RobberDoor me={me} setMe={setMe} onIn={enter} />}</main>
        {inside && logs.length > 0 && <ActivityLog logs={logs} />}
      </div>
    </section>
  );
}
