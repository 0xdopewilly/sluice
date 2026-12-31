/* Explorer links, kept apart from the chain code so the page frame does not have to load it.
   This is OKX's own X Layer explorer: it marks transactions that carry a post-quantum signature. */
export const explorerTx = (hash: string) => `https://web3.okx.com/explorer/x-layer/evm/tx/${hash}`;
export const explorerAddr = (a: string) => `https://web3.okx.com/explorer/x-layer/evm/address/${a}`;
