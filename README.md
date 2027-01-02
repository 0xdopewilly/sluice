# Sluice

[![Rob our vault. Here is its bot's private key.](app/public/og-rob.png)](https://sluicevault.com/rob)

A post-quantum vault for people who let bots trade memecoins on X Layer, including the ones they find on Pump.fun.

A trading bot needs a key on a server, and that key can leak. With Sluice the bot gets a session key that can only trade the tokens you list, at prices you signed. Its buys have a daily limit, and the key stops working after at most 7 days. Part of every sale moves into a cold chamber that only a post-quantum key can open.

**Live at [sluicevault.com](https://sluicevault.com)**, on X Layer mainnet. Want to see it work first? [Try to rob it](https://sluicevault.com/rob). It is free, and you need no wallet.

Built for the X Layer x Pump.fun Post-Quantum Ecosystem Hackathon. The contracts, the app and the scripts here were written during the event. Our first vaults also use Fusebox, an earlier project by the same builder, for one check: a daily cap circuit that every new session has to pass. New vaults do not need it.

| Folder | What is in it |
| --- | --- |
| `contracts/` | The vault, the factories, the session policy, the canary, and their tests (Foundry) |
| `app/` | The website and console (Vite, React, viem) |
| `app/scripts/` | The script that checks the public vault's first eight post-quantum signatures, the ten free attacks on it, and a small bot you can run |
| `app/vendor/` | X Layer's post-quantum SDK, unchanged |

`contracts/src/interfaces/ITapeout.sol` and `contracts/src/libraries/Sockets.sol` come from Fusebox and are unchanged.

## For judges

| What you score | What is there | Where to check |
| --- | --- | --- |
| Post-quantum integration | Starting a session, stopping the bot and taking back the trading balance each need an ML-DSA-65 signature. The savings open only with an SLH-DSA one. X Layer's own precompiles check both, on mainnet. | [Proof page](https://sluicevault.com/#/proof), or `npm run verify` below |
| Business model | The safe that trading bots get paid to offer. The trader pays 0.25% of each sale, and the bot or app that brought them keeps half, for as long as the vault exists. The contract does the split, and it is live. | [Partners page](https://sluicevault.com/#/partners), and [the rates below](#business-model) |
| Users and activity | A public vault whose bot key is printed on the page, so anyone can try to rob it and keep what they get out. For 24 hours its savings held real prize money, and nobody got them out. So far 14 wallets that are not ours made 67 transactions, and 4 of them made a vault of their own. One came back the next day and opened their savings with their own Recovery Card. That person is a tester, in a bounty with 25 USDT0 locked in a contract. It is open until Jan 4 2027, 22:59 UTC. [How we count](#real-use-so-far). | [Rob it](https://sluicevault.com/rob), [the bounty](https://sluicevault.com/#/bounty) |
| Completeness and design | We have run every step on mainnet. A guide lights up each button, in English, on phone and desktop. | [Launch](https://sluicevault.com/#/app), [How to use](https://sluicevault.com/#/guide) |

Two minutes, no wallet: [rob the public vault for free](https://sluicevault.com/rob), then press the check button on the [Proof page](https://sluicevault.com/#/proof). Four of its ten ready attacks use real post-quantum signatures copied from X Layer. The same ten run from a terminal with `npm run attack`.

## Where to read the code

Start with the vault, [`contracts/src/sluice/QuantumSessionVault.sol`](contracts/src/sluice/QuantumSessionVault.sol). It is about 650 lines, and everything that can move money is in it.

| Function | Who can call it with success |
| --- | --- |
| [`executeSession`](contracts/src/sluice/QuantumSessionVault.sol#L335) | The bot, inside the signed limits. This is also where the fee and the savings share are taken |
| [`registerSession`](contracts/src/sluice/QuantumSessionVault.sol#L289) | ML-DSA-65 signature: starts a session |
| [`mlDsaKillSwitch`](contracts/src/sluice/QuantumSessionVault.sol#L394) | ML-DSA-65 signature: stops every session |
| [`mlDsaWithdrawHot`](contracts/src/sluice/QuantumSessionVault.sol#L438) | ML-DSA-65 signature: takes back the trading balance |
| [`coldSweep`](contracts/src/sluice/QuantumSessionVault.sol#L408) | SLH-DSA signature: opens the savings |
| [`rotateMlDsaKey`](contracts/src/sluice/QuantumSessionVault.sol#L462) | SLH-DSA signature: replaces the warm key |

Then: [`PQVerifier.sol`](contracts/src/sluice/PQVerifier.sol) asks X Layer's two checks, [`NativeFusePolicy.sol`](contracts/src/sluice/policy/NativeFusePolicy.sol) decides which sessions are allowed on new vaults ([`FuseboxSessionPolicy.sol`](contracts/src/sluice/FuseboxSessionPolicy.sol) does it on older ones), [`FeeSplit.sol`](contracts/src/sluice/FeeSplit.sol) pays partners, and [`TesterBounty.sol`](contracts/src/sluice/TesterBounty.sol) holds the prizes. The tests are in [`contracts/test/sluice/`](contracts/test/sluice), and [`LeakedKey.t.sol`](contracts/test/sluice/LeakedKey.t.sol) plays a thief who has the bot's key.

## Three keys

| Key | Scheme | Where it lives | What it can do |
| --- | --- | --- | --- |
| Hot | ECDSA (secp256k1) | On the bot | Trade inside the signed limits |
| Warm | ML-DSA-65 (FIPS 204) | In your browser, encrypted with your password | Start a session, stop everything, take back the trading balance |
| Cold | SLH-DSA-SHA2-128s (FIPS 205) | On your Recovery Card, offline | Open the cold chamber, replace the warm key |

The vault checks the warm and cold signatures with X Layer's own precompiles, `0x786C617965720000000000000000000000000100` for ML-DSA-65 and `0x786C617965720000000000000000000000000101` for SLH-DSA. Every signature covers the chain, the vault, the action, a counter and an end time, so it cannot be used twice or anywhere else.

The app makes its keys and signs inside the page with X Layer's official SDK, `xlayer-pqc` from [okx/xlayer-sdk](https://github.com/okx/xlayer-sdk/tree/main/pqc/js). It is not on npm yet, so an unchanged copy is in `app/vendor/xlayer-pqc`. The public arena vault below was created and run with the same SDK. The check script also asks a newer release of the library that SDK is built on, and the chain. All three agree.

## On X Layer mainnet (chain 196)

| What | Address |
| --- | --- |
| Vault factory, with the partner share | [0xE263ab4aC43841A957795bdd2053646B41d22f4D](https://web3.okx.com/explorer/x-layer/evm/address/0xE263ab4aC43841A957795bdd2053646B41d22f4D) |
| Session policy for new vaults, up to 2 OKB a day | [0xd79178855b9e2600662FE52C8C379a40230e4533](https://web3.okx.com/explorer/x-layer/evm/address/0xd79178855b9e2600662FE52C8C379a40230e4533) |
| Session policy for new vaults, up to 200 OKB a day | [0x06e5Bc834dC0D743a8Ae310cB3ae4Eefce208AE4](https://web3.okx.com/explorer/x-layer/evm/address/0x06e5Bc834dC0D743a8Ae310cB3ae4Eefce208AE4) |
| Older session policy with Fusebox, up to 2 OKB a day | [0xE4D38e2f6A7867b6C04e30acB886d16e9b638c20](https://web3.okx.com/explorer/x-layer/evm/address/0xE4D38e2f6A7867b6C04e30acB886d16e9b638c20) |
| Older session policy with Fusebox, up to 200 OKB a day | [0x49Ce8DE9D366A3Eef9C2AFDA1CBfA41543202468](https://web3.okx.com/explorer/x-layer/evm/address/0x49Ce8DE9D366A3Eef9C2AFDA1CBfA41543202468) |
| First factory, made the arena vault | [0xB0080F5AfdA5DF843e557C42B6a7D1b8ACc4A4F3](https://web3.okx.com/explorer/x-layer/evm/address/0xB0080F5AfdA5DF843e557C42B6a7D1b8ACc4A4F3) |
| First session policy, used by the arena vault | [0x3f9F0B47e6c8524c8B8f1c2f28e1e674cB1B1eC9](https://web3.okx.com/explorer/x-layer/evm/address/0x3f9F0B47e6c8524c8B8f1c2f28e1e674cB1B1eC9) |
| Quantum canary | [0x44245f9815B9a6D238e09e21837f352E7A4d6C36](https://web3.okx.com/explorer/x-layer/evm/address/0x44245f9815B9a6D238e09e21837f352E7A4d6C36) |
| Public arena vault | [0x3479DC1fA96AF60fa74B043edF17E8598ec587ED](https://web3.okx.com/explorer/x-layer/evm/address/0x3479DC1fA96AF60fa74B043edF17E8598ec587ED) |
| Tester bounty, holds 25 USDT0 in prizes | [0x273D70b71332b4Ea41DF305F97a95eE5482fdb8A](https://web3.okx.com/explorer/x-layer/evm/address/0x273D70b71332b4Ea41DF305F97a95eE5482fdb8A) |

The source of both factories, all five policies, the canary and the public arena vault is published on Sourcify as an exact match. Both factories deploy the same vault code.

The canary publishes a secp256k1 public key whose private key nobody knows. Only somebody who can break that kind of key can trip it. Once it trips, every vault that watches it refuses bot trades and new sessions, while the kill switch, the withdrawal and the Recovery Card still work. The [Proof page](https://sluicevault.com/#/proof) can show this on the live arena vault for free, as a simulation.

Treat it as a public warning, not a shield: a thief with such a computer may never touch it. Nobody can switch it on by hand, and that includes us. The [live canary](https://web3.okx.com/explorer/x-layer/evm/address/0x44245f9815B9a6D238e09e21837f352E7A4d6C36) has nine functions and no owner. A comment in `ISluice.sol` mentions an owner-triggered demo. That is `DemoQuantumCanary.sol`, which is only for rehearsals, and the public vault does not watch it.

## What Sluice uses of X Layer's post-quantum work

X Layer lists its parts on [its own page](https://web3.okx.com/explorer/x-layer/evm/post-quantum).

| Part | In Sluice |
| --- | --- |
| ML-DSA-65 | The warm key: start a session, stop every session, take the trading balance back |
| SLH-DSA-SHA2-128s | The Recovery Card: open the savings, replace the warm key |
| Native verification on mainnet | Starting a session, stopping the bot, every withdrawal and replacing the warm key need a signature that the vault checks with one of the two precompiles. Trades inside a session are signed with the bot's ordinary key |
| SDK | The app makes its keys and signs with `xlayer-pqc` |
| Explorer labels | The first eight post-quantum transactions of the public vault, listed below, carry one |
| Wallet upgrade | X Layer already keeps a record of wallets that switched off their old key, at `0x97cfa1f04861fec1d3093caae908261fbe4e61ae`. On Jan 1 2027 we counted 157 wallets that did it in five hours (read straight from that contract). We looked closer at 53 of them: for 50 it was their first transaction, so they were new wallets and not old ones being upgraded. We ran the whole app as one of those wallets on a private copy of X Layer: making a vault, trading, stopping the bot, and taking OKB back out. All 27 steps passed. A vault never records the wallet that made it and that wallet's key cannot move its money, so upgrading later changes nothing here. The Proof page checks any wallet against that record, and the app shows the answer for yours. Signing inside OKX Wallet with an upgraded account is not tested |
| Quantum Protection badge (SBT) | The same check on the Proof page says if a wallet holds the badge X Layer gives to upgraded wallets. Two contracts give it out, `0xb6cFCEf7BFA347e9976d2a22Eec6b8E48002Db04` and `0xCA8dc945Efa666a52159DAA9E2c3145F8979806F`, and we read both. Sluice only reads it: nothing in a vault depends on it |

Every transaction sent from the app also carries Sluice's X Layer [Builder Code](https://web3.okx.com/onchainos/dev-docs/xlayer/developer/builder-codes/overview), `877mbm5u5st8lpla`, so X Layer can count what people do here. The contracts ignore it.

## The public arena

The arena vault holds real OKB, and its bot key is printed in the app on purpose. Anyone can use that key. It can make small trades inside its limits, and it cannot reach the cold chamber. If you do get the savings out, they are yours, and please tell us how. From Dec 31 2026, 20:00 UTC to Jan 1 2027, 20:00 UTC the savings held real prize money: about $25 at the start, raised to about $50 after 73 minutes ([the transaction](https://web3.okx.com/explorer/x-layer/evm/tx/0x2e776c2a1fbcfb31b172740c3eee9ad44f9a9a122495a86057e8701941898dc1)). Nobody got the savings out. After those 24 hours we took the money back with the cold key ([the transaction](https://web3.okx.com/explorer/x-layer/evm/tx/0x374f6208348605756ffcdd13cb8a0b0cf9611a1c2037179a92bf539db3acf490)), and the arena keeps running with a smaller amount.

The page is a game with three locks, and X Layer gives every answer:

1. **The guard.** Find the biggest trade the bot key may make, by asking the vault.
2. **The paper trail.** Eight real orders, signed by the owner. Find the one that opened the savings.
3. **The signature.** Rebuild the payment it was made for. X Layer's own SLH-DSA check says yes or no.

After that comes the money, with ten ready attacks, a form to plan your own, and two real transactions for people with a wallet. The three locks can be opened. As far as we know, the savings cannot, and nobody has done it. Judges in a hurry can press "Skip the locks". At the door the page asks for an X name, prints it on a robber's card and offers to post it. Anyone can press "Play without posting". Whoever opens the first lock earns a card with a rank. The name and the card stay in the browser. We count visits and opened locks with Vercel's cookie-free counter, and never the name. The card is only a picture. It is not a token.

These are the vault's first eight post-quantum transactions, in order. OKX's explorer marks each one with a green bar: "This transaction uses an X Layer post-quantum signature". The bot's normal trades further down do not have it.

| Action | Key | Transaction |
| --- | --- | --- |
| Opened the cold chamber with the Recovery Card key | Cold, SLH-DSA | [0x346006da…8efcbc](https://web3.okx.com/explorer/x-layer/evm/tx/0x346006daf77f6132870cca5d1bd410ebe8710d9f4cbd56045fc3d52ba58efcbc) |
| Started a session | Warm, ML-DSA | [0x9a15aa6d…212bfd](https://web3.okx.com/explorer/x-layer/evm/tx/0x9a15aa6d326b802ba920a8c218a15e7b983641b6e8729b09e6cfe5e40f212bfd) |
| Took back part of the trading balance | Warm, ML-DSA | [0xba7856c7…b29cd8](https://web3.okx.com/explorer/x-layer/evm/tx/0xba7856c789c7f15c29114e002b46b4a941926a5978c3a80698e8708d5cb29cd8) |
| Stopped every session (kill switch) | Warm, ML-DSA | [0x91dcc96c…bedd24](https://web3.okx.com/explorer/x-layer/evm/tx/0x91dcc96c7940acf20a696de89ad2ea2dce17f9f7c258d2914864b77960bedd24) |
| Replaced the warm key, which reopened the vault | Cold, SLH-DSA | [0x66394e27…71109c](https://web3.okx.com/explorer/x-layer/evm/tx/0x66394e27aae15797e870a499423d8fb1abf9d430347e79407fd40b42cc71109c) |
| Started the public session with the new warm key | Warm, ML-DSA | [0x095424f4…f56cf8](https://web3.okx.com/explorer/x-layer/evm/tx/0x095424f4eb685a8ed47443e56aa9c07b1b4234cee591c05fe425aef5cef56cf8) |
| Renewed the public session on Dec 31, with a wider price range | Warm, ML-DSA | [0x7fc1f76f…f9b12f](https://web3.okx.com/explorer/x-layer/evm/tx/0x7fc1f76f65926843bd45cd2c01e70c330a69229b1925947d93ec82a5bcf9b12f) |
| Renewed it again on Dec 31, so 100 visitors a day can trade instead of 20 | Warm, ML-DSA | [0x54c81355…dc19e8](https://web3.okx.com/explorer/x-layer/evm/tx/0x54c813556a6091a1d72d435909136a1013bf9b484e02ebd0d2cc9417a5dc19e8) |

Two more came after the 24 hours: the cold key [took the prize money back](https://web3.okx.com/explorer/x-layer/evm/tx/0x374f6208348605756ffcdd13cb8a0b0cf9611a1c2037179a92bf539db3acf490), and the warm key [renewed the public session](https://web3.okx.com/explorer/x-layer/evm/tx/0xe2645aaa21b5bb7867ba2e52385a9b3a771ec3cc13e7197db6afff8f36cfceca) until Jan 8 2027. That makes ten, and the vault's `pqNonce` says the same.

The renewed price range is wide on purpose: from 5% to 300% of the price on Dec 31. The token had just lost more than 80% in a day, and a narrow range would have locked every visitor out. The daily limit is now 0.05 OKB, but the bot's side never holds more than 0.02 OKB. That, plus any tokens the vault holds at that moment, is the most a thief could take, unless we refill it. The bot key cannot open the cold chamber.

We also pressed the two real arena buttons once ourselves, to show what the bot key can and cannot do:

| Action with the public bot key | Result | Transaction |
| --- | --- | --- |
| Tried to spend 1,000 WOKB | Refused with `OverPerTxCap` | [0xd6081274…ab4915a](https://web3.okx.com/explorer/x-layer/evm/tx/0xd608127491e2e6495d321ae4f0658e9bc815835ad1bd31f17f10426b2ab4915a) |
| Bought a token for 0.0005 WOKB | Allowed | [0x9ddbddf1…5781435](https://web3.okx.com/explorer/x-layer/evm/tx/0x9ddbddf1991158435dcfe91b34f4e961b2650ff18bea66088c6ba94b75781435) |
| Sold it again | Allowed, and part of the sale went to the cold chamber | [0xcd4c1ed4…433cef4](https://web3.okx.com/explorer/x-layer/evm/tx/0xcd4c1ed491e282b6a39853f79ef43c5a52683d2f639abf67b2ac89ce3433cef4) |

## Real use so far

Counted on Jan 2 2027 at 10:15 UTC.

| On X Layer, by wallets that are not ours | |
| --- | --- |
| Wallets | 14. Twelve of them used the public vault |
| Transactions that went through | 67: 42 on the public vault, 4 new vaults, and 21 by testers on their own vaults. One wallet made 16 of them |
| Vaults made by others | 4. Three belong to testers, who traded with them. One is still empty |
| Came back on another day | 1, a tester |
| Savings taken | 0 |

| On the website | |
| --- | --- |
| Visitors | about 810 |
| Opened the robbery page | about 660 |
| Opened all three locks | about 180 |
| Sent the free attacks | about 245 |

**The first tester.** On Jan 1, 20 minutes after we announced the bounty, a wallet that had never been used on X Layer received its first OKB. It then did the whole first day on its own:

| Step | Key | Transaction |
| --- | --- | --- |
| Made a vault | Their own wallet | [0x5b83ed84…e40224b8](https://web3.okx.com/explorer/x-layer/evm/tx/0x5b83ed8422e11c2ff66354552956f1c8ec45761497ec2cd40143cd57e40224b8) |
| Started a session | Their own ML-DSA-65 key. OKX's explorer marks it with the green bar | [0xcf7fd6e9…4055ea3c](https://web3.okx.com/explorer/x-layer/evm/tx/0xcf7fd6e9814e21b5acf997a106eafcf8604f6149f1919bb5b70cfaa44055ea3c) |
| Put in 0.005 OKB | Their own wallet | [0x9427d6f5…50b6b367](https://web3.okx.com/explorer/x-layer/evm/tx/0x9427d6f5d064bf1200cdc684a38eb90d2283341e3e9b9b335af6986350b6b367) |
| The bot bought | Bot key | [0x42f4c8ef…c6b8ef88](https://web3.okx.com/explorer/x-layer/evm/tx/0x42f4c8eff8210a0aef5516d735fc6552adbfed455bf391ccb3e17bb0c6b8ef88) |
| The bot sold, and part of the sale went into savings | Bot key | [0xabc09872…14d1ec0f](https://web3.okx.com/explorer/x-layer/evm/tx/0xabc0987215d0f288056a8951d060a232496ff6fe6f276933e128769314d1ec0f) |

**The same person came back the next day,** and used every key a vault has:

| Step | Key | Transaction |
| --- | --- | --- |
| Started a new session | Their ML-DSA-65 key | [0x177973f9…72ef2126](https://web3.okx.com/explorer/x-layer/evm/tx/0x177973f9dccb29780dbc8c1621f2274669a61d486ef03f1783e9c3f772ef2126) |
| The bot bought | Bot key | [0xff958761…6f1a3c89](https://web3.okx.com/explorer/x-layer/evm/tx/0xff9587619156e56b24bd82bdfda1797c9f3bc78f5d35c84a2999d90c6f1a3c89) |
| The bot sold | Bot key | [0xb0719bd3…03e1e64a](https://web3.okx.com/explorer/x-layer/evm/tx/0xb0719bd35bb76ec81e18c2c33350c62293b4645dd7138c4797deaa9c03e1e64a) |
| Stopped the bot | Their ML-DSA-65 key | [0xaef8d311…b41a011f](https://web3.okx.com/explorer/x-layer/evm/tx/0xaef8d311588734b4362c0792d0c8a643a5d04d288e50d1ef6f5faef6b41a011f) |
| Took back the bot's money | Their ML-DSA-65 key | [0x28e1ebd4…1a93a9ce](https://web3.okx.com/explorer/x-layer/evm/tx/0x28e1ebd409aee8fea957bd5e6a70943a1c284b289e1dfc29874752561a93a9ce) |
| Opened the savings | The SLH-DSA key on their Recovery Card | [0xcc18ce5d…f2a5104b](https://web3.okx.com/explorer/x-layer/evm/tx/0xcc18ce5d344e2d390196bb40ea10c73c76f123b0398b79a6f4a1acdef2a5104b) |

Then they sent a report, and we changed three things the same day:

- A tester's steps now come back in any browser, read from X Layer.
- Every Recovery Card has a name. The vault says which card it needs, and a wrong one is refused at once.
- Before a wallet opens, the page shows the address and the amount it must show. Wallet errors are plain sentences.

Two more testers have finished their first day. Testers can win $5 for a useful report, so they are testers, not customers. The bounty contract counts two reports. One is ours, sent to try every step ourselves. We do not count it, and it cannot win.

The first table can be checked on X Layer. The second comes from Vercel's visitor counter. It starts again every day, so somebody who came back after midnight UTC is counted twice, and our own visits are in it. The free attacks are simulated on X Layer and leave no transaction.

The one person who came back was offered a prize, like every tester: the bounty asks for two days of use, at least 20 hours apart. Nobody without a prize in sight has come back yet. We count by wallet, from X Layer, and will keep saying which is which.

## Reproducible verification steps

The quickest way is the [Proof page](https://sluicevault.com/#/proof). It runs the first check in your browser and needs nothing installed.

To run everything yourself you need Node 22 or newer. No wallet and no key is needed, and nothing is sent to the chain. Every step starts in the main folder of this repository.

**1. Check the first eight post-quantum signatures of the arena vault**

```sh
cd app
npm install
npm run verify
cd ..
```

For each transaction the script reads the calldata from mainnet, rebuilds the exact 32 bytes that were signed, and asks the official SDK, a newer release of the library it is built on, and the live precompile. All three have to say yes. Then it changes one bit, and all three have to say no.

**2. Ask the vault yourself**

```sh
cast call 0x3479DC1fA96AF60fa74B043edF17E8598ec587ED "coldBalance()(uint256)" --rpc-url https://rpc.xlayer.tech
cast call 0x3479DC1fA96AF60fa74B043edF17E8598ec587ED "pqNonce()(uint256)" --rpc-url https://rpc.xlayer.tech
```

The first is what the cold chamber holds. The second counts the post-quantum actions the vault has accepted.

**3. Run the contract tests**

```sh
git submodule update --init
cd contracts
forge test --match-path "test/sluice/*" --no-match-path "test/sluice/Fork*.t.sol"
forge test --match-path "test/sluice/Fork*.t.sol" --fork-url https://rpc.xlayer.tech
cd ..
```

`LeakedKey.t.sol` plays the thief: a fake token, a pool pushed to a bad price, and buying and selling over and over. The last test command trades against a copy of the live chain. It takes about a minute and prints nothing until it is done.

**4. Run the example bot**

```sh
cd app
npm install
npm run bot
cd ..
```

It asks the live public vault about three trades: one inside the limits, one far too large, and one in a token its owner never listed. The first is allowed and the other two are refused. These are simulations. `npm run bot -- --send` makes one real buy and one real sale, and needs a wallet of your own in `RELAYER_KEY` to pay the gas.

**5. Run the app**

```sh
cd app
npm install
npm run dev
```

## Business model

**Sluice is the safe that trading bots get paid to offer.**

People give a trading bot pocket money, because the bot holds the key to all of it. That is a real risk: in October 2026, [$953,000 left 48 wallets tied to one bot in 94 seconds](https://cointelegraph.com/news/bloom-bot-hackers-953k-faster-popcorn), and the cause is still disputed. In 2024, [11 users of another bot lost $3 million](https://cointelegraph.com/news/banana-gun-crypto-bot-refunds-3m), and its team said it would repay them.

With Sluice the trader keeps the money in their own vault, and the bot can never reach the savings. So a trader can trust a bot with more.

| | |
| --- | --- |
| Who pays | The trader: 0.25% of each sale a session makes. Creating a vault, deposits, buying, withdrawals and sweeps have no Sluice fee |
| Who brings them | Trading bots and apps, groups, and people who launched a coin |
| Why a bot would offer it | Traders can dare to put in more, and a bot earns from its own fee. It also gets half of ours, and its server no longer holds a key to the savings |
| Why it lasts | The partner is written into the vault when it is made. Nobody can change it later, and that includes us |
| What it costs us | Starting a session on a new vault costs Sluice nothing. We run no server that holds money or keys |

The fee is taken before the cold chamber gets its share. The rate and the address it pays are fixed when the factory is deployed, and the contract refuses any rate above 1%.

**Partners keep half.** A trading app or bot that brings a trader names its own address when the vault is made. From then on half of that vault's fee is theirs. The fee collects in a small `FeeSplit` contract, and anyone can call `pay()` to send both halves out. The shares cannot be changed, a partner gets no key, and the trader pays the same with or without one. A trader can also name their own second address, which works as a discount.

| Sales in a month | Fee | Partner | Sluice |
| --- | --- | --- | --- |
| $100,000 | $250 | $125 | $125 |
| $1,000,000 | $2,500 | $1,250 | $1,250 |

The fee is taken from every sale, including one that loses money.

**A scenario, not a forecast.** The biggest trading app on X Layer did $16.9 million of trading there in the 7 days to Jan 2 2027, and the last of those days was much slower than the rest ([DefiLlama's data](https://api.llama.fi/overview/dexs/xlayer)). If half of its trading is sales, and one sale in ten came from a Sluice vault, the fee would be about $2,800 a month at the pace of that last day, and about $9,100 at the pace of the week. Half of it goes to the app. Reaching all of that trading needs the next vault version, because today's vaults trade on Uniswap V2 only.

**Today.** No partner has joined yet, and the fees so far are close to zero. The Partners page reads the real totals from the contract.

**Older vaults.** Vaults made before the evening of Jan 1 2027 (UTC) use an older policy that pays Fusebox $0.001 from a prepaid balance. Anyone could have used that balance up on purpose, for about the same in gas, and blocked new sessions. New vaults use [`NativeFusePolicy.sol`](contracts/src/sluice/policy/NativeFusePolicy.sol), which has no balance to use up. A vault can never change its policy, so the older vaults still need theirs topped up. Running sessions, withdrawals and the Recovery Card never depend on it.

## Pump.fun

Pump.fun shows X Layer coins and lets people trade them from its app. Sluice works with the same coins:

- Paste a coin's Pump.fun link on the Launch page. If the coin has a WOKB pool on the exchange our vaults use, the bot can trade it inside your limits.
- Before a coin goes on the list, the app buys and sells it in a free simulation ([`RoundTripProbe.sol`](contracts/src/sluice/RoundTripProbe.sol)). Some taxed coins trade their own tax in the middle of a sale, and then the pool refuses the sale. A vault could buy such a coin and be stuck with it until the Recovery Card takes it out, so the app does not let you add it. Some of these coins do it only when enough tax has piled up, so they sell in one hour and not in the next. The simulation fills that tax box first, to catch those too.
- On Jan 1 2027 we ran that check on the 54 busiest coins with a WOKB pool on that exchange. 38 passed, and they made about 92% of the day's trading in those 54. The other 16 were refused: 13 could not be sold at that moment, and 3 more would be refused later.
- Every coin in the console links back to its Pump.fun page.
- Someone who launched a coin can make a link that suggests it (`#/app?ref=<their address>&coin=<the coin>`) and earns half of the fee from the vaults it brings.

These are links. Pump.fun has no public contracts or API for X Layer that we could find, so trades go straight to the coin's WOKB pool and prices are read from that pool. A comment in `ISluice.sol` says Pump.fun graduations list on that exchange. We have not been able to confirm it, and the deployed source cannot be edited, so please go by this section.

## What comes next

Vaults made today trade on Uniswap V2 on X Layer. That is fixed in their code. After the event we plan a new vault version that also trades on Uniswap V3 and through OKX DEX. The keys, the limits, the cold chamber and the partner share stay the same. None of this is built yet.

## Built in the open

The repository went public on Dec 31 2026, with its whole history. [Open an issue](https://github.com/0xdopewilly/sluice/issues) for anything that is wrong or confusing. If it could cost somebody money, read [SECURITY.md](SECURITY.md) first.

## What it does not protect against

- A stolen bot key can still make bad trades inside your price range. It can buy up to the daily limit, and sell the tokens you listed at the low end of that range. The limit counts per bot key and starts again at midnight UTC, so a thief could use two days' worth around midnight. The cold chamber is not affected.
- If a token falls below your range, the bot cannot sell it until you sign a new range.
- X Layer itself, the trading pools and your own wallet still use today's signatures. Sluice adds post-quantum control over its vaults. It does not change the chain.
- If you lose the Recovery Card, nobody can open the cold chamber, and that includes us.
- The contracts have tests but no paid audit. Start small.
