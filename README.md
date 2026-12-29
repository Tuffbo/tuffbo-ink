<p align="center">
  <a href="https://tuffbo.com"><img src="web/art/hero.webp" alt="The Tuffbo robot" width="720"></a>
</p>

# Tuffbo

Ten tools for people who use [Ink](https://inkonchain.com). They help you get paid, check a token before you buy it, and keep your wallet out of other people’s business.

Use them at **[tuffbo.com](https://tuffbo.com)**. News is on [X](https://x.com/tuffboAI).

## What’s in it

| Tool                  | What it does                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------- |
| **Pay Link**          | Send a link, get paid in dollars. The other person signs once and we pay the network fee. |
| **Dollar Account**    | Send USDC or USDT0. We check the address first and pay the fee.                           |
| **Bite First**        | Finds out if you can sell a token before you buy it.                                      |
| **Fake Crowd**        | Looks at the newest trades and counts how many came through the same place.               |
| **Ghost Trade**       | Buy from a new address that doesn’t point back to your wallet.                            |
| **One-Time Address**  | A new address for everyone who pays you.                                                  |
| **Smell the Address** | Spots an address that only looks like the one you know.                                   |
| **Let Go**            | Takes back token permissions you forgot about.                                            |
| **Night Watch**       | Watches the tokens in your wallet and warns you when one turns bad. For $TUFF holders.    |

The [docs](https://tuffbo.com/docs) show each one step by step.

## $TUFF

Our token lives on Ink at this address:

```
0x5B2b5fF510b7A72aCB8ecDdB5037D9Fcbb0DDe08
```

If the address is different, it isn’t ours. Its price can drop to zero.

Siren reads every coin movement on Ink. When a token takes coins out of a wallet that never allowed it, we try the same move on a new wallet in a simulation. If it works there too, the theft goes on a public list, all our tools turn the token down, and holders of 100,000 $TUFF who have the token get a warning.

The Shortlist shows new tokens on Ink that hold real money and passed our tests. Everybody can read it. A wallet with 100,000 $TUFF sees each token an hour earlier and can get a ping.

A wallet with 100,000 $TUFF can turn on Night Watch. It warns you when a token turns bad, money leaves, somebody gets a permission, or a copied address shows up in your history, and it tells you when you get paid. You also get a key for 100 token checks a day, for a bot or an AI agent. With 500,000, all of this covers five more wallets. Siren and the other tools are open to everyone. More on [the token page](https://tuffbo.com/docs/token).

## Good to know

- Your wallet’s key never leaves your wallet. The keys for private balances and one-time addresses are made in your browser from a signature, and they stay there.
- A token that passes Bite First can still go bad later. The test tells you what happens now.
- Ghost Trade goes through [Railgun](https://railgun.org) on Ethereum and then over the official bridge to Ink. It costs real Ethereum fees, so it makes little sense for a few dollars. If too few people have made similar deposits, you’re easier to guess, and the page tells you to wait.
- Nobody has audited this code. Start small.

## Run it yourself

You need Node 24 or newer and [Foundry](https://getfoundry.sh).

```sh
npm install
npm run build:contracts
npm run build
npm start
```

For the tests, which start private copies of a blockchain with Foundry’s `anvil`:

```sh
npm test
npm run typecheck
```

## Where things are

| Folder       | What’s inside                                                       |
| ------------ | ------------------------------------------------------------------- |
| `web/`       | The website                                                         |
| `src/`       | The checks and the money parts, one folder per tool, and the server |
| `contracts/` | The small contract that tastes a token, and nasty test tokens       |
| `scripts/`   | Rehearsals against real chains and private copies of them           |
| `test/`      | Tests                                                               |

The Ghost Trade engine is in `src/ghost/` and runs in a worker, `web/ghost.worker.ts`.

## Found a problem?

Open an issue. If it could cost somebody money, please don’t post it in public. Send us a message on [X](https://x.com/tuffboAI) first.

## License

[GPL-3.0](LICENSE). The private proofs use [snarkjs](https://github.com/iden3/snarkjs), which has the same license. The website lists every package it ships at [tuffbo.com/licenses.txt](https://tuffbo.com/licenses.txt).
