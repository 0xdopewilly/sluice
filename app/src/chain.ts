import {
  createPublicClient, createWalletClient, custom, http,
  keccak256, encodeAbiParameters, parseAbiParameters, type Address,
  getAddress,
} from 'viem';
import { BUILDER_TAG } from './builder';

export const RPC = 'https://rpc.xlayer.tech';

export const xlayer = {
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
  blockExplorers: { default: { name: 'OKX Explorer', url: 'https://web3.okx.com/explorer/x-layer/evm' } },
} as const;

// Live verified mainnet (chain 196) addresses.
export const ADDR = {
  factory: '0xE263ab4aC43841A957795bdd2053646B41d22f4D',
  policy: '0xd79178855b9e2600662FE52C8C379a40230e4533',      // up to 2 OKB a day
  bigPolicy: '0x06e5Bc834dC0D743a8Ae310cB3ae4Eefce208AE4',   // up to 200 OKB a day
  firstFactory: '0xB0080F5AfdA5DF843e557C42B6a7D1b8ACc4A4F3',   // made the public arena vault
  mainnetCanary: '0x44245f9815B9a6D238e09e21837f352E7A4d6C36',
  wokb: '0xe538905cf8410324e03A5A23C1c177a474D59b2b',
  memeFactory: '0xDf38F24fE153761634Be942F9d859f3DBA857E95',
} as const satisfies Record<string, Address>;

// A couple of known live WOKB meme pairs to pre-load; the UI also accepts any pasted token.
export const KNOWN_TOKENS: { symbol: string; address: Address }[] = [
  { symbol: 'Quantum Dog', address: '0xA3382264C05ab4D5355F0d822c620BC1C090f204' },   // on chain: 量子狗
];
/** What a coin's own name means in English, for coins we looked at ourselves. The page shows the real name too. */
export const ENGLISH: Record<string, string> = {
  '0xa3382264c05ab4d5355f0d822c620bc1c090f204': 'Quantum Dog',   // 量子狗
  '0x1ec639bd0da5b45b63f2939fc9b9bf3c36aa98bb': 'Quantum Cat',   // 量子猫
};

export const pub = createPublicClient({ chain: xlayer, transport: http(RPC) });

// Every signature carries an end time, counted from the chain's own clock so a wrong device clock cannot
// break it: 5 minutes for a post-quantum signature, 2 minutes for a trade.
export const PQ_TTL = 300, ORDER_TTL = 120;
export async function chainTime(plusSeconds = 0): Promise<bigint> {
  return (await pub.getBlock()).timestamp + BigInt(plusSeconds);
}

// Prices are WOKB wei per token base unit, scaled by this. Mirrors QuantumSessionVault.PRICE_ONE.
export const PRICE_ONE = 10n ** 24n;
export const MAX_MARKETS = 16;

export { explorerTx, explorerAddr } from './links';

// With several wallet extensions installed they fight over window.ethereum (Binance often wins).
// Prefer OKX's own namespace, then an OKX entry in the providers array, then whatever is injected.
export function resolveProvider(): any {
  const w = window as any;
  if (w.okxwallet) return w.okxwallet;
  const eth = w.ethereum;
  if (!eth) return null;
  if (Array.isArray(eth.providers)) {
    const okx = eth.providers.find((p: any) => p?.isOkxWallet || p?.isOKExWallet);
    return okx || eth.providers[0];
  }
  return eth;
}

export type WalletOption = { kind: string; label: string; provider: any; icon?: string };

// List every injected wallet so the user can pick one that broadcasts direct to the chain RPC
// (MetaMask / Rabby) instead of OKX, whose relay backend is geo-blocked in some regions.
export function listWallets(): WalletOption[] {
  const w = window as any;
  const eth = w.ethereum;
  const providers: any[] = eth ? (Array.isArray(eth.providers) ? eth.providers : [eth]) : [];
  const out: WalletOption[] = [];
  const seen = new Set<any>();
  const add = (kind: string, label: string, provider: any) => { if (provider && !seen.has(provider)) { seen.add(provider); out.push({ kind, label, provider }); } };
  const okx = w.okxwallet || providers.find((p: any) => p?.isOkxWallet || p?.isOKExWallet);
  add('okx', 'OKX', okx);
  add('rabby', 'Rabby', providers.find((p: any) => p?.isRabby) || w.rabby);
  add('metamask', 'MetaMask', providers.find((p: any) => p?.isMetaMask && !p?.isOkxWallet && !p?.isRabby));
  providers.forEach((p: any, i: number) => add('injected' + i, 'Browser wallet', p));
  return out;
}

// EIP-6963: each wallet announces its true identity, so Binance can't masquerade as MetaMask.
type Eip6963 = { info: { uuid: string; name: string; rdns: string; icon?: string }; provider: any };
const announced: Eip6963[] = [];
if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', (e: any) => {
    const d = e.detail as Eip6963;
    if (d?.info?.uuid && !announced.some((a) => a.info.uuid === d.info.uuid)) announced.push(d);
  });
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

export async function discoverWallets(): Promise<WalletOption[]> {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('eip6963:requestProvider'));
  await new Promise((r) => setTimeout(r, 350));
  if (announced.length) return announced.map((a) => ({ kind: a.info.rdns || a.info.uuid, label: a.info.name, provider: a.provider, icon: a.info.icon }));
  return listWallets(); // legacy fallback when no wallet supports EIP-6963
}

export async function connectWallet(provider?: any) {
  const eth = provider || resolveProvider();
  if (!eth) throw new Error(/Android|iPhone|iPad|Mobi/i.test(navigator.userAgent)
    ? 'On a phone, open this page in the browser inside your wallet app, such as OKX Wallet or MetaMask.'
    : 'No wallet found. Install OKX Wallet, MetaMask or Rabby.');
  // Force the account picker so the site permission is granted to the account the user actually selects.
  // Without this, MetaMask can return its "selected" address while the site is permitted for a different
  // one, and the later eth_sendTransaction fails with 4100 (account not authorized).
  try { await eth.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] }); }
  catch { /* some wallets do not support this; fall through to eth_requestAccounts */ }
  const accounts: string[] = await eth.request({ method: 'eth_requestAccounts' });
  try {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0xc4' }] });
  } catch (e: any) {
    if (e?.code === 4902) {
      await eth.request({
        method: 'wallet_addEthereumChain',
        params: [{
          chainId: '0xc4', chainName: 'X Layer',
          nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
          rpcUrls: [RPC], blockExplorerUrls: ['https://web3.okx.com/explorer/x-layer/evm'],
        }],
      });
    }
  }
  return { account: accounts[0] as Address, wallet: walletFor(eth, accounts[0] as Address), provider: eth };
}
export const walletFor = (eth: any, account: Address) => createWalletClient({ account, chain: xlayer, transport: custom(eth), dataSuffix: BUILDER_TAG });

/** Tells the app when the person picks another account in the wallet, or disconnects it there. */
export function followWallet(eth: any, tell: (account: Address | null) => void): () => void {
  const on = (list: string[]) => tell(list?.[0] ? getAddress(list[0]) : null);
  eth?.on?.('accountsChanged', on);
  return () => eth?.removeListener?.('accountsChanged', on);
}

// ---- action-hash helpers (must mirror QuantumSessionVault exactly) ----
export type Market = { token: Address; minPrice: bigint; maxPrice: bigint };
export type Grant = { sessionKey: Address; dailyCap: bigint; perTxCap: bigint; expiry: bigint; markets: Market[] };
const grantTuple = {
  components: [
    { name: 'sessionKey', type: 'address' }, { name: 'dailyCap', type: 'uint128' },
    { name: 'perTxCap', type: 'uint128' }, { name: 'expiry', type: 'uint64' },
    { name: 'markets', type: 'tuple[]', components: [
      { name: 'token', type: 'address' }, { name: 'minPrice', type: 'uint128' }, { name: 'maxPrice', type: 'uint128' }] },
  ], name: 'grant', type: 'tuple',
} as const;

export const registerActionHash = (grant: Grant) => keccak256(encodeAbiParameters([grantTuple], [grant]));

export const rotateActionHash = (newMldsaPkHash: `0x${string}`) =>
  keccak256(encodeAbiParameters(parseAbiParameters('bytes32'), [newMldsaPkHash]));

export const sweepActionHash = (to: Address, token: Address, amount: bigint, unwrapToNative: boolean) =>
  keccak256(encodeAbiParameters(parseAbiParameters('address, address, uint256, bool'), [to, token, amount, unwrapToNative]));

export const withdrawHotActionHash = (to: Address, amount: bigint, unwrapToNative: boolean) =>
  keccak256(encodeAbiParameters(parseAbiParameters('address, uint256, bool'), [to, amount, unwrapToNative]));

export const ZERO32 = '0x0000000000000000000000000000000000000000000000000000000000000000';

// ---- ABIs (only what the app calls) ----
export const factoryAbi = [
  { type: 'function', name: 'createVault', stateMutability: 'nonpayable',
    inputs: [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'address' }],
    outputs: [{ type: 'address' }] },
  { type: 'function', name: 'vaultCount', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'allVaults', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'splitCount', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'splitOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'broughtBy', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'address[]' }] },
  { type: 'function', name: 'feesReceived', stateMutability: 'view', inputs: [{ type: 'uint256' }, { type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'isVault', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'vaultsOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'address[]' }] },
  { type: 'event', name: 'VaultCreated',
    inputs: [{ name: 'vault', type: 'address', indexed: true }, { name: 'creator', type: 'address', indexed: true },
             { name: 'slhRootPk', type: 'bytes32', indexed: true }, { name: 'mldsaPkHash', type: 'bytes32', indexed: false },
             { name: 'canary', type: 'address', indexed: false }, { name: 'policy', type: 'address', indexed: false }] },
] as const;

const orderTuple = {
  components: [
    { name: 'side', type: 'uint8' }, { name: 'token', type: 'address' },
    { name: 'amountIn', type: 'uint128' }, { name: 'amountOutMin', type: 'uint128' },
    { name: 'orderNonce', type: 'uint64' }, { name: 'deadline', type: 'uint64' },
  ], name: 'order', type: 'tuple',
} as const;

export const vaultAbi = [
  { type: 'function', name: 'depositHotNative', stateMutability: 'payable', inputs: [], outputs: [] },
  { type: 'function', name: 'registerSession', stateMutability: 'nonpayable',
    inputs: [{ type: 'bytes' }, { type: 'bytes' }, grantTuple, { type: 'uint64' }], outputs: [] },
  { type: 'function', name: 'executeSession', stateMutability: 'nonpayable', inputs: [orderTuple, { type: 'bytes' }], outputs: [] },
  { type: 'function', name: 'mlDsaKillSwitch', stateMutability: 'nonpayable', inputs: [{ type: 'bytes' }, { type: 'bytes' }, { type: 'uint64' }], outputs: [] },
  { type: 'function', name: 'coldSweep', stateMutability: 'nonpayable',
    inputs: [{ type: 'bytes' }, { type: 'bytes' }, { type: 'address' }, { type: 'address' }, { type: 'uint256' }, { type: 'bool' }, { type: 'uint64' }], outputs: [] },
  { type: 'function', name: 'mlDsaWithdrawHot', stateMutability: 'nonpayable',
    inputs: [{ type: 'bytes' }, { type: 'bytes' }, { type: 'address' }, { type: 'uint256' }, { type: 'bool' }, { type: 'uint64' }], outputs: [] },
  { type: 'function', name: 'rotateMlDsaKey', stateMutability: 'nonpayable',
    inputs: [{ type: 'bytes' }, { type: 'bytes' }, { type: 'bytes32' }, { type: 'uint64' }], outputs: [] },
  { type: 'function', name: 'mldsaPkHash', stateMutability: 'view', inputs: [], outputs: [{ type: 'bytes32' }] },
  { type: 'function', name: 'slhRootPk', stateMutability: 'view', inputs: [], outputs: [{ type: 'bytes32' }] },
  { type: 'function', name: 'bandOf', stateMutability: 'view', inputs: [{ type: 'address' }, { type: 'address' }], outputs: [{ type: 'uint128' }, { type: 'uint128' }] },
  { type: 'function', name: 'pqDigest', stateMutability: 'view', inputs: [{ type: 'uint8' }, { type: 'uint64' }, { type: 'bytes32' }], outputs: [{ type: 'bytes32' }] },
  { type: 'function', name: 'hashSwapOrder', stateMutability: 'view', inputs: [orderTuple], outputs: [{ type: 'bytes32' }] },
  { type: 'function', name: 'coldBalance', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'hotAvailable', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'hotCap', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'fusePolicy', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'killed', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'skimBps', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'canaryIntact', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
  { type: 'event', name: 'SluiceSkimmed', inputs: [{ name: 'riffleSkim', type: 'uint256' }, { name: 'weirOverflow', type: 'uint256' }, { name: 'newColdBalance', type: 'uint256' }] },
  // The vault's own reasons for saying no, so the app can read them back out of a revert.
  ...([
    'CanaryTripped', 'BadPqKey', 'PqVerifyFailed', 'SigExpired', 'SessionExpiredOrStale', 'UnknownSigner', 'OrderNonceUsed',
    'OverPerTxCap', 'OverDailyCap', 'WouldTouchCold', 'BadToken', 'Killed_', 'NoPair', 'EmptyReserves', 'ZeroActualIn',
    'SlippageExceeded', 'Expired', 'OverHotBalance', 'NativeTransferFailed', 'SessionTooLong', 'BadMarkets', 'TokenNotAllowed', 'PriceOutOfBand',
    'CeilingExceeded', 'GrantRejectedByFuse',
  ] as const).map((name) => ({ type: 'error', name, inputs: [] }) as const),
  { type: 'error', name: 'GrantExceedsCeiling', inputs: [{ name: 'dailyCap', type: 'uint128' }, { name: 'perTxCap', type: 'uint128' }] },
] as const;

export const erc20Abi = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
] as const;

/* One partner's share of the fee, and ours. Anyone may pay it out. */
export const splitAbi = [
  { type: 'function', name: 'received', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'totalPaid', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'pay', stateMutability: 'nonpayable', inputs: [], outputs: [{ type: 'uint256' }, { type: 'uint256' }] },
] as const;

export const policyAbi = [
  { type: 'function', name: 'maxDailyCap', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint128' }] },
  { type: 'function', name: 'sponsoredBalance', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'feePerRegistration', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
] as const;

export const canaryAbi = [
  { type: 'function', name: 'tripped', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
] as const;

export const v2FactoryAbi = [
  { type: 'function', name: 'getPair', stateMutability: 'view', inputs: [{ type: 'address' }, { type: 'address' }], outputs: [{ type: 'address' }] },
] as const;
export const v2PairAbi = [
  { type: 'function', name: 'getReserves', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint112' }, { type: 'uint112' }, { type: 'uint32' }] },
  { type: 'function', name: 'token0', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
] as const;
