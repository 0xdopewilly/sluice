/* The one code sample, shown in the console and in the docs. It is complete:
   it uses viem only, and the same hash and sign steps as this app. */
export const BOT_SAMPLE = `import { createPublicClient, createWalletClient, defineChain, http, parseAbi, parseEther } from 'viem'
import { privateKeyToAccount, sign, serializeSignature } from 'viem/accounts'

const chain = defineChain({ id: 196, name: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.xlayer.tech'] } } })
const abi = parseAbi([
  'struct Order { uint8 side; address token; uint128 amountIn; uint128 amountOutMin; uint64 orderNonce; uint64 deadline; }',
  'function hashSwapOrder(Order order) view returns (bytes32)',
  'function executeSession(Order order, bytes sig)',
])
const vault = process.env.SLUICE_VAULT          // your vault address
const token = process.env.TOKEN                 // a token with a WOKB pool

// The session key signs. It needs no OKB. The relayer sends and pays the gas.
const sessionKey = process.env.SLUICE_SESSION_KEY
const relayer = createWalletClient({ account: privateKeyToAccount(process.env.RELAYER_KEY), chain, transport: http() })
const reader = createPublicClient({ chain, transport: http() })

const order = {
  side: 0,                                      // 0 buys, 1 sells
  token, amountIn: parseEther('0.002'),
  amountOutMin: BigInt(process.env.MIN_OUT),    // set it from a quote, so a bad price reverts
  orderNonce: BigInt(Date.now()), deadline: BigInt(Math.floor(Date.now() / 1000) + 120),
}
const hash = await reader.readContract({ address: vault, abi, functionName: 'hashSwapOrder', args: [order] })
const sig = serializeSignature(await sign({ hash, privateKey: sessionKey }))

// The vault checks the signer and every limit. Over a limit, this reverts.
await relayer.writeContract({ address: vault, abi, functionName: 'executeSession', args: [order, sig] })`;
