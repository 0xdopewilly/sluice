import { txIsland } from '../fx/txStore';
import { explorerTx } from '../links';

/* One voice for every transaction in the console. Each screen calls these at
   the matching moment of its handler, so the island under the nav always tells
   the truth about what is happening on chain 196.

     island.signing('Signing ML-DSA-65', 'Register session')   before a PQ signature
     island.pending('Register session')                        before send()
     island.mined('Session registered', hash)                  when it lands
     island.failed('Register failed', reason)                  on any error
     island.blocked('Raid blocked', reason)                    when the firewall says no

   They only narrate. They never touch a key, a wallet or a contract. */
export const island = {
  signing(title: string, detail?: string) {
    txIsland.show({ phase: 'signing', title, detail });
  },
  pending(title: string, detail = 'Broadcasting to chain 196') {
    txIsland.show({ phase: 'pending', title, detail });
  },
  mined(title: string, hash?: string, detail = 'Mined on X Layer') {
    txIsland.show({ phase: 'mined', title, detail, href: hash ? explorerTx(hash) : undefined });
  },
  failed(title: string, reason?: string) {
    txIsland.show({ phase: 'failed', title, detail: reason });
  },
  blocked(title: string, reason?: string) {
    txIsland.show({ phase: 'blocked', title, detail: reason });
  },
  hide() {
    txIsland.hide();
  },
};

/* A user-facing sentence for an error thrown by a wallet or a contract call. */
export function reasonOf(e: unknown): string {
  const s = String((e as { shortMessage?: string })?.shortMessage || (e as Error)?.message || e);
  if (/user rejected|denied/i.test(s)) return 'You declined it in the wallet';
  return s.slice(0, 140);
}
