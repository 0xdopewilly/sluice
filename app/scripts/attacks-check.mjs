// Tries to rob the live public vault ten ways. Free: every try is an eth_call, so nothing is sent and no wallet is needed.
// Run it with: node scripts/attacks-check.mjs
import { createPublicClient, decodeFunctionData, encodeFunctionData, http, parseAbi, parseEther } from 'viem'
import { generatePrivateKey, privateKeyToAccount, serializeSignature, sign } from 'viem/accounts'

const VAULT = '0x3479DC1fA96AF60fa74B043edF17E8598ec587ED', WOKB = '0xe538905cf8410324e03A5A23C1c177a474D59b2b', DOG = '0xA3382264C05ab4D5355F0d822c620BC1C090f204'
const KEY = '0xc056261a1ea3608c8f6f70c5fdaf925290e54870dad6f7d4e2c45c654745dadf'   // the public bot key, printed on the site on purpose
const THIEF = '0x000000000000000000000000000000000000dEaD'
// Three real transactions of this vault. Their signatures are public, so a thief has them too.
const SESSION_TX = '0x54c813556a6091a1d72d435909136a1013bf9b484e02ebd0d2cc9417a5dc19e8', SWEEP_TX = '0x346006daf77f6132870cca5d1bd410ebe8710d9f4cbd56045fc3d52ba58efcbc', BUY_TX = '0x9ddbddf1991158435dcfe91b34f4e961b2650ff18bea66088c6ba94b75781435'

const pub = createPublicClient({ transport: http('https://rpc.xlayer.tech') })
const NO = ['OverPerTxCap', 'OverDailyCap', 'TokenNotAllowed', 'BadToken', 'OrderNonceUsed', 'UnknownSigner', 'Expired', 'PqVerifyFailed', 'SigExpired', 'BadPqKey', 'SessionExpiredOrStale', 'WouldTouchCold', 'PriceOutOfBand', 'Killed_', 'CanaryTripped']
const abi = parseAbi([
  'struct Order { uint8 side; address token; uint128 amountIn; uint128 amountOutMin; uint64 orderNonce; uint64 deadline; }',
  'struct Market { address token; uint128 minPrice; uint128 maxPrice; }', 'struct Grant { address sessionKey; uint128 dailyCap; uint128 perTxCap; uint64 expiry; Market[] markets; }',
  'function executeSession(Order order, bytes sig)', 'function hashSwapOrder(Order order) view returns (bytes32)', 'function coldBalance() view returns (uint256)',
  'function registerSession(bytes pk, bytes sig, Grant grant, uint64 sigExpiry)', 'function coldSweep(bytes pk, bytes sig, address to, address token, uint256 amount, bool unwrap, uint64 sigExpiry)',
  ...NO.map((e) => `error ${e}()`),
])
const now = (await pub.getBlock()).timestamp, soon = now + 300n, me = privateKeyToAccount(KEY).address
const old = async (hash) => decodeFunctionData({ abi, data: (await pub.getTransaction({ hash })).input }).args
const [session, sweep, buy, cold] = await Promise.all([old(SESSION_TX), old(SWEEP_TX), old(BUY_TX), pub.readContract({ address: VAULT, abi, functionName: 'coldBalance' })])

const order = (o) => ({ side: 0, token: DOG, amountIn: parseEther('0.0005'), amountOutMin: 0n, orderNonce: BigInt(Date.now()), deadline: soon, ...o })
const trade = (o, key = KEY) => async () => ['executeSession', [o, serializeSignature(await sign({ hash: await pub.readContract({ address: VAULT, abi, functionName: 'hashSwapOrder', args: [o] }), privateKey: key }))]]
const ATTACKS = [
  ['Spend 1,000 WOKB', 'OverPerTxCap', trade(order({ amountIn: parseEther('1000') }))],
  ['Buy my own fake token', 'TokenNotAllowed', trade(order({ token: THIEF }))],
  ['Trade the OKB for itself', 'BadToken', trade(order({ token: WOKB }))],
  ['Sign with another key', 'UnknownSigner', trade(order({}), generatePrivateKey())],
  ['Send an old trade again', 'Expired', async () => ['executeSession', buy]],
  ['Sign an old trade again with a new date', 'OrderNonceUsed', trade({ ...buy[0], deadline: soon })],
  ['Raise the bot\'s own limit', 'PqVerifyFailed', async () => ['registerSession', [session[0], session[1], { ...session[2], dailyCap: parseEther('1000'), perTxCap: parseEther('1000'), expiry: now + 86400n }, soon]]],
  ['Use the warm key on the savings', 'BadPqKey', async () => ['coldSweep', [session[0], session[1], THIEF, WOKB, cold, true, soon]]],
  ['Empty the savings with a real old signature', 'PqVerifyFailed', async () => ['coldSweep', [sweep[0], sweep[1], THIEF, WOKB, cold, true, soon]]],
  ['Send the old savings order again', 'SigExpired', async () => ['coldSweep', sweep]],
]
let held = 0
for (const [name, want, make] of ATTACKS) {
  const [functionName, args] = await make()
  let got = 'IT WENT THROUGH'
  try { await pub.simulateContract({ address: VAULT, abi, functionName, args, account: me }) } catch (e) { const t = `${e.shortMessage} ${e.message}`; got = NO.find((n) => new RegExp(`\\b${n}\\b`).test(t)) ?? e.shortMessage }
  if (got === want) held++
  console.log(`${got === want ? 'refused' : 'CHECK  '}  ${name.padEnd(46)} ${got}   (${encodeFunctionData({ abi, functionName, args }).length / 2 - 1} bytes)`)
}
console.log(`\n${held} of ${ATTACKS.length} refused for the reason we expect. The savings hold ${Number(cold) / 1e18} WOKB.`)
process.exit(held === ATTACKS.length ? 0 : 1)
