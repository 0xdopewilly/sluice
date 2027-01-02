/* Which transactions this browser sent, by contract. Only the hashes are kept. The bounty page reads each one back
   from X Layer before it counts for anything. */
const KEY = 'sluice.steps';
const all = (): Record<string, string[]> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
export const sentTo = (contract: string) => all()[contract.toLowerCase()] ?? [];
export function remember(contract: string, ...hashes: string[]) {
  const map = all(), k = contract.toLowerCase();
  map[k] = [...new Set([...(map[k] ?? []), ...hashes])].slice(-60);
  try { localStorage.setItem(KEY, JSON.stringify(map)); } catch { /* private mode: the page can still look on X Layer */ }
  dispatchEvent(new Event('sluice:step'));
}
/* Vaults whose every step this browser knows: it made them, or it looked them up on X Layer. */
export const knowAll = (...vaults: string[]) => remember('all', ...vaults.map((v) => v.toLowerCase()));
export const knowsAll = (vault: string) => sentTo('all').includes(vault.toLowerCase());
