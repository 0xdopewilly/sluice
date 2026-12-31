// Checks Sluice's post-quantum signatures from public data, with X Layer's own SDK.
//
// For every transaction in proof-txs.json it reads the calldata from X Layer mainnet, rebuilds the exact
// 32 bytes that were signed, and asks three times whether the signature is good:
//   1. xlayer-pqc, the official SDK from okx/xlayer-sdk, which the Sluice app signs with
//   2. a newer @noble/post-quantum, as a second opinion
//   3. the live precompile on chain 196, through a free eth_call
// Then it changes one bit of the message, and all three must say no.
//
// No key and no wallet is needed, and nothing is sent. How to run it is in the README.
import { createPublicClient, http, parseAbi, decodeFunctionData, keccak256, encodeAbiParameters, parseAbiParameters, stringToHex, zeroHash } from 'viem'
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js'
import * as ml from 'xlayer-pqc/ml-dsa'
import * as slh from 'xlayer-pqc/slh-dsa'
import { readFileSync } from 'node:fs'

const { vault, txs } = JSON.parse(readFileSync(new URL('./proof-txs.json', import.meta.url), 'utf8'))
const chain = createPublicClient({ transport: http(process.env.RPC ?? 'https://rpc.xlayer.tech') })

const abi = parseAbi([
  'struct Market { address token; uint128 minPrice; uint128 maxPrice; }',
  'struct Grant { address sessionKey; uint128 dailyCap; uint128 perTxCap; uint64 expiry; Market[] markets; }',
  'function registerSession(bytes pk, bytes sig, Grant grant, uint64 sigExpiry)',
  'function mlDsaKillSwitch(bytes pk, bytes sig, uint64 sigExpiry)',
  'function mlDsaWithdrawHot(bytes pk, bytes sig, address to, uint256 amount, bool unwrap, uint64 sigExpiry)',
  'function coldSweep(bytes pk, bytes sig, address to, address token, uint256 amount, bool unwrap, uint64 sigExpiry)',
  'function rotateMlDsaKey(bytes pk, bytes sig, bytes32 newKeyHash, uint64 sigExpiry)',
])
const hash = (types, values) => keccak256(encodeAbiParameters(parseAbiParameters(types), values))
const grantType = abi.find((x) => x.name === 'registerSession').inputs[2]

// What each action signs, in the same order as QuantumSessionVault.sol.
const ACTIONS = {
  registerSession: { id: 1, by: 'warm', of: ([grant]) => keccak256(encodeAbiParameters([grantType], [grant])) },
  mlDsaKillSwitch: { id: 2, by: 'warm', of: () => zeroHash },
  coldSweep: { id: 3, by: 'cold', of: (a) => hash('address, address, uint256, bool', a) },
  rotateMlDsaKey: { id: 4, by: 'cold', of: (a) => hash('bytes32', a) },
  mlDsaWithdrawHot: { id: 5, by: 'warm', of: (a) => hash('address, uint256, bool', a) },
}
const TAG = keccak256(stringToHex('SLUICE_PQ_V1'))

const KEYS = {
  warm: { name: 'ML-DSA-65', sdk: ml, noble: ml_dsa65, input: (pk, msg, sig) => ml.encodeVerifyInput(pk, sig, msg) },
  cold: { name: 'SLH-DSA-SHA2-128s', sdk: slh, noble: slh_dsa_sha2_128s, input: (pk, msg, sig) => slh.encodeVerifyInput(pk, msg, sig) },
}
async function ask(key, pk, msg, sig) {
  const { data } = await chain.call(key.sdk.ethCallRequest(key.input(pk, msg, sig)))
  return [key.sdk.verify(pk, msg, sig), key.noble.verify(sig, msg, pk), key.sdk.decodeOutput(data)]
}
const flip = (msg) => { const m = Uint8Array.from(msg); m[0] ^= 1; return m }
const word = (r) => r.map((x) => (x ? 'yes' : 'no ')).join('  ')

let failed = 0
async function check(title, key, pk, msg, sig) {
  const [good, bad] = await Promise.all([ask(key, pk, msg, sig), ask(key, pk, flip(msg), sig)]), ok = good.every(Boolean) && !bad.some(Boolean)
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${title.padEnd(18)} ${key.name.padEnd(18)} signed: ${word(good)}   one bit changed: ${word(bad)}`)
}

console.log(`vault ${vault}\nanswers in order: X Layer's SDK, a second library, the live precompile\n`)
const onChain = await Promise.all(txs.map(({ hash }) => chain.getTransaction({ hash })))
for (const [i, { hash: h, nonce }] of txs.entries()) {
  const tx = onChain[i]
  if (tx.to.toLowerCase() !== vault.toLowerCase()) throw new Error(`${h} was not sent to the vault`)
  const { functionName, args } = decodeFunctionData({ abi, data: tx.input }), action = ACTIONS[functionName], key = KEYS[action.by]
  const [pk, sig] = args, sigExpiry = args.at(-1)
  const digest = hash('bytes32, uint256, address, uint8, uint256, uint64, bytes32', [TAG, 196n, vault, action.id, BigInt(nonce), sigExpiry, action.of(args.slice(2, -1))])
  await check(functionName, key, key.sdk.fromHex(pk), key.sdk.fromHex(digest), key.sdk.fromHex(sig))
}

console.log('\nfresh keys, made now: each library signs and the other one checks')
for (const key of Object.values(KEYS)) {
  const { publicKey: pk, secretKey: sk } = key.sdk.generate(), msg = crypto.getRandomValues(new Uint8Array(32))
  await check('SDK signs', key, pk, msg, key.sdk.sign(sk, msg))
  await check('second one signs', key, pk, msg, key.noble.sign(msg, sk))
}
console.log(failed ? `\n${failed} FAILED` : '\nEvery signature checks out, and every changed message is refused.')
process.exit(failed ? 1 : 0)
