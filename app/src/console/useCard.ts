import { useEffect, useState } from 'react';
import type { Address } from 'viem';
import { pub, vaultAbi } from '../chain';
import { keepReading } from './keepReading';

const SEED_BYTES = 48;
/* The secret on a card, however somebody hands it over: the file, its text, or the seed alone, with the spaces and line breaks
   a notes app adds. Empty when it is not all there. */
export function seedIn(text: string): string {
  const all = text.replace(/\s+/g, ''); let seed = all;
  try { const j = JSON.parse(all); if (j && typeof j === 'object') seed = String(j.sluiceColdSeed ?? j.coldSeed ?? ''); } catch { /* it is the seed itself */ }
  seed = seed.replace(/^0x/i, '');
  return new RegExp(`^[0-9a-f]{${SEED_BYTES * 2}}$`, 'i').test(seed) ? seed : '';
}

/* The public key of the Recovery Card a vault was made with. It never changes, so it is read once. */
const known = new Map<string, string>();
const ask = (vault: Address, blockNumber?: bigint) => pub.readContract({ address: vault, abi: vaultAbi, functionName: 'slhRootPk', blockNumber }) as Promise<string>;
/** The same key for somebody who cannot wait for the page to have read it. It gives up after 12 seconds, so the card box never hangs. */
export async function cardOf(vault: Address): Promise<string> {
  const r = known.get(vault) ?? await Promise.race([ask(vault), new Promise<never>((_, no) => setTimeout(() => no(new Error('X Layer did not answer.')), 12_000))]);
  known.set(vault, r); return r;
}
export function useCard(vault: Address | null): string | null {
  const [root, setRoot] = useState<string | null>(() => (vault && known.get(vault)) || null);
  useEffect(() => {
    setRoot((vault && known.get(vault)) || null);
    if (vault && !known.has(vault)) return keepReading((at) => ask(vault, at), (r) => { known.set(vault, r); setRoot(r); }, true);
  }, [vault]);
  return root;
}
