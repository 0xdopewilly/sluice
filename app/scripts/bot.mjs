// A small trading bot for a Sluice vault. It holds a session key and nothing else.
//
//   npm run bot                     try it on the public vault. Nothing is sent and no wallet is needed.
//   npm run bot -- --send           send one buy and one sell. RELAYER_KEY pays the gas.
//
// To run it on your own vault, set SLUICE_VAULT, SLUICE_SESSION_KEY and TOKEN.
import { createPublicClient, createWalletClient, defineChain, formatEther, formatUnits, http, parseAbi, parseEther } from 'viem'
import { privateKeyToAccount, serializeSignature, sign } from 'viem/accounts'

const chain = defineChain({ id: 196, name: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [process.env.RPC ?? 'https://rpc.xlayer.tech'] } } })
const vault = process.env.SLUICE_VAULT ?? '0x3479DC1fA96AF60fa74B043edF17E8598ec587ED'
const token = process.env.TOKEN ?? '0xA3382264C05ab4D5355F0d822c620BC1C090f204'
// The public vault's bot key. It is printed on the site on purpose, so it is no secret. Keep your own out of your code.
const key = process.env.SLUICE_SESSION_KEY ?? '0xc056261a1ea3608c8f6f70c5fdaf925290e54870dad6f7d4e2c45c654745dadf'
const size = parseEther(process.env.SIZE ?? '0.0005'), WOKB = '0xe538905cf8410324e03A5A23C1c177a474D59b2b'

const abi = parseAbi([
  'struct Order { uint8 side; address token; uint128 amountIn; uint128 amountOutMin; uint64 orderNonce; uint64 deadline; }',
  'function hashSwapOrder(Order order) view returns (bytes32)', 'function executeSession(Order order, bytes sig)',
  'function factory() view returns (address)', 'function coldBalance() view returns (uint256)',
  'function getPair(address, address) view returns (address)', 'function getReserves() view returns (uint112, uint112, uint32)', 'function token0() view returns (address)',
  'function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)',
  'error OverPerTxCap()', 'error OverDailyCap()', 'error TokenNotAllowed()', 'error PriceOutOfBand()', 'error SessionExpiredOrStale()', 'error UnknownSigner()', 'error CanaryTripped()', 'error Killed_()', 'error SlippageExceeded()',
])
const chainRead = createPublicClient({ chain, transport: http() }), read = (address, functionName, args = []) => chainRead.readContract({ address, abi, functionName, args })
const bot = privateKeyToAccount(key), pair = await read(await read(vault, 'factory'), 'getPair', [WOKB, token]), decimals = await read(token, 'decimals')

// What a trade returns right now, less 5%. The vault also checks the price range its owner signed.
async function least(side, amountIn) {
  const [[a, b], first] = await Promise.all([read(pair, 'getReserves'), read(pair, 'token0')])
  const [wokb, tokens] = first.toLowerCase() === WOKB.toLowerCase() ? [a, b] : [b, a], [from, to] = side === 0 ? [wokb, tokens] : [tokens, wokb]
  return ((amountIn * 997n * to) / (from * 1000n + amountIn * 997n) * 95n) / 100n
}
async function order(side, amountIn, what = token) {
  const { timestamp } = await chainRead.getBlock()
  const o = { side, token: what, amountIn, amountOutMin: what === token ? await least(side, amountIn) : 0n, orderNonce: BigInt(Date.now()), deadline: timestamp + 120n }
  return [o, serializeSignature(await sign({ hash: await read(vault, 'hashSwapOrder', [o]), privateKey: key }))]
}
async function ask(title, args) {
  try { await chainRead.simulateContract({ address: vault, abi, functionName: 'executeSession', args, account: bot.address }); console.log('ALLOWED ', title) }
  catch (e) { console.log('REFUSED ', title, '->', e.walk?.((x) => x.data?.errorName)?.data?.errorName ?? e.shortMessage) }
}

console.log(`vault ${vault}\nbot   ${bot.address}\n`)
if (!process.argv.includes('--send')) {
  await ask(`buy with ${formatEther(size)} WOKB`, await order(0, size))
  await ask('buy with 1,000 WOKB', await order(0, parseEther('1000')))
  await ask('buy a token its owner never listed', await order(0, size, '0x000000000000000000000000000000000000dEaD'))
  console.log('\nThese were simulations on the live contract. Nothing was sent.')
} else {
  if (!process.env.RELAYER_KEY) throw new Error('Set RELAYER_KEY to a wallet with a little OKB on X Layer. It only pays the gas.')
  const relayer = createWalletClient({ chain, transport: http(), account: privateKeyToAccount(process.env.RELAYER_KEY) })
  const send = async (args) => { const hash = await relayer.writeContract({ address: vault, abi, functionName: 'executeSession', args }), r = await chainRead.waitForTransactionReceipt({ hash }); if (r.status !== 'success') throw new Error(`refused: ${hash}`); return hash }
  const before = await read(vault, 'coldBalance')
  console.log('bought', await send(await order(0, size)))
  const held = await read(token, 'balanceOf', [vault]); console.log('holds ', formatUnits(held, decimals), 'tokens')
  console.log('sold  ', await send(await order(1, held)))
  console.log('savings grew by', formatEther((await read(vault, 'coldBalance')) - before), 'WOKB')
}
