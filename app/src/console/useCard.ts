import { useEffect, useState } from 'react';
import type { Address } from 'viem';
import { pub, vaultAbi } from '../chain';
import { keepReading } from './keepReading';

/* The public key of the Recovery Card a vault was made with. It never changes, so it is read once. */
const known = new Map<string, string>();
export function useCard(vault: Address | null): string | null {
  const [root, setRoot] = useState<string | null>(() => (vault && known.get(vault)) || null);
  useEffect(() => {
    setRoot((vault && known.get(vault)) || null);
    if (vault && !known.has(vault)) return keepReading((at) => pub.readContract({ address: vault, abi: vaultAbi, functionName: 'slhRootPk', blockNumber: at }) as Promise<string>, (r) => { known.set(vault, r); setRoot(r); }, true);
  }, [vault]);
  return root;
}
