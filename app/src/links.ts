/* Explorer links, kept apart from the chain code so the page frame does not have to load it. */
export const explorerTx = (hash: string) => `https://www.oklink.com/xlayer/tx/${hash}`;
export const explorerAddr = (a: string) => `https://www.oklink.com/xlayer/address/${a}`;
