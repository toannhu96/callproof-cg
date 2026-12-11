# CallProof for X

**Who on crypto X is actually right?** Paste a link to an X post that calls a coin. CallProof reads the post, prices the call with CoinGecko data, grades it at 1 hour, 24 hours and 7 days, and lets any wallet stamp the call's fingerprint on Solana so the record survives even if the post is deleted.

Built for **Long Tail: a CoinGecko API × Superteam Solana hackathon**, Analytics, Data & Media track.

- Live app: https://callproof-cg.vercel.app
- Demo video (under 3 minutes): https://x.com/toannhu_it/status/2131441606838657273

## What it does

1. **Reads the post.** Our server fetches the post from X by its id. Author, text and exact time come from X, not from whoever pasted the link.
2. **Finds the coin.** Code extracts `$cashtags` and Solana token addresses from the text and confirms each one on CoinGecko. A post that names no coin CoinGecko tracks is refused.
3. **Reads the direction.** Claude Haiku answers five bounded questions about the text: is it a price call, which of the found coins it is about, bullish or bearish, how specific, and whether it is a news repost. The model never produces a price, a return or a verdict, and it cannot name a coin that code did not find.
4. **Prices and grades.** The entry price is the CoinGecko price at the post's time. Each horizon is graded hit, miss or flat, with the return compared to holding the same stance on Bitcoin.
5. **Issues a verdict.** Follow, Skip, Fade or No record, from fixed rules on the author's record as it stood when the post was made. No look-ahead.
6. **Shows the evidence.** Every outside request behind a number is stored as a receipt: endpoint, parameters, HTTP status and the SHA-256 of the response body, with a `curl` line you can run with your own key.
7. **Stamps it on Solana.** Any wallet can write the call's fingerprint to Solana as a memo. The server reads the transaction back from the chain before showing it.

## How CoinGecko API is used

CoinGecko data is the product: without it there is no coin, no price and no grade. All calls go through `packages/core/src/coingecko/client.ts`.

| Need | Endpoint |
| --- | --- |
| Cashtag to coin (best market-cap rank among exact symbol matches) | `GET /search` |
| Coin logo and Solana contract address | `GET /coins/{id}` |
| Price history of a listed coin | `GET /coins/{id}/market_chart/range` |
| Solana token by contract address | `GET /onchain/networks/solana/tokens/{address}` |
| One-minute price history of a Solana token, inactive pools included | `GET /onchain/networks/solana/tokens/{address}/ohlcv/minute` |
| Price now, listed coins | `GET /simple/price` |
| Price now, Solana tokens | `GET /onchain/simple/networks/solana/token_price/{addresses}` |
| Key check in CI | `GET /key` |

Two price sources, chosen per coin:

- **Solana tokens** (named by address, or a listed coin that has a Solana contract) are priced from one-minute candles of the token's most liquid pool. All three horizons are graded. This is the long-tail case: tokens with no exchange listing still get graded, and a token whose pool went quiet keeps its history.
- **Other listed coins** (for example BTC) are priced from CoinGecko's market chart, which is hourly for past dates on the Analyst plan. The price used is the hourly point nearest the wanted time, and the 1-hour horizon is marked "not graded" rather than graded on data too coarse for it.

Price data by [CoinGecko](https://www.coingecko.com). On-chain data provided by [GeckoTerminal](https://www.geckoterminal.com). Both credits appear in the footer of every page.

## How Solana is used

- **Onchain data.** Solana tokens are identified by mint address and priced from Solana DEX pools through CoinGecko's onchain endpoints.
- **Signed transaction.** A call's fingerprint is the SHA-256 of a fixed JSON object: post id, author, post time, hash of the text, coin, direction and entry price. Stamping writes `callproof:v1:<fingerprint>` to Solana with the SPL Memo program, signed and paid for by the user's wallet.
- **Wallet connect.** The call page finds installed wallets through Wallet Standard and asks the chosen one to sign and send the transaction.
- **Solana Action (Blink).** The same transaction is served as a Solana Action at `/api/actions/stamp/<call id>`, with `/actions.json` mapping call pages to it, so any Blink-aware client can stamp a call.
- **Verification.** `POST /api/v1/calls/<id>/proofs` takes only a signature. The server reads the transaction from a Solana RPC node and stores the stamp only if it succeeded and carries exactly this call's memo. Signer and time come from the chain.

The cluster is `devnet` by default. Set `SOLANA_CLUSTER=mainnet-beta` to stamp on mainnet.

## Run it

Requirements: Node 22 or later, and pnpm (`corepack enable`).

```bash
pnpm install
```

```bash
cp .env.example .env
```

Fill in `.env`:

| Variable | Required | What it is |
| --- | --- | --- |
| `COINGECKO_API_KEY` | yes | CoinGecko Pro key, Analyst plan or higher |
| `ANTHROPIC_API_KEY` | yes | Lets Claude read post text; without it posts stay pending |
| `X_BEARER_TOKEN` | no | X API token: paid fallback for reading posts, adds follower counts |
| `SOLANA_CLUSTER` | no | `devnet` (default) or `mainnet-beta` |
| `SOLANA_RPC_URL` | no | RPC endpoint for that cluster; defaults to the public one |
| `DATABASE_URL` | no | Postgres connection string; empty uses a local in-process database |
| `CRON_SECRET` | for deploys | Secret the daily grader route requires |
| `NEXT_PUBLIC_SITE_URL` | for deploys | Public URL of the site |

Next.js reads `.env` from `apps/web`, so link it there once:

```bash
ln -s ../../.env apps/web/.env
```

Check that your key's plan covers every endpoint the app uses (saves the responses under `fixtures/`):

```bash
pnpm probe
```

Start the app:

```bash
pnpm dev
```

Open http://localhost:3000 and paste an X post link such as `https://x.com/<user>/status/<id>`.

Other commands:

| Command | What it does |
| --- | --- |
| `pnpm test` | Unit and database tests (Vitest; the database runs in memory) |
| `pnpm e2e` | Builds the app and runs it in Chromium against stand-ins for CoinGecko, X, the Anthropic API and a Solana RPC node |
| `pnpm typecheck` | Type-checks every package |
| `pnpm seed:posts links.txt` | Checks a file of X post links, one per line |
| `pnpm db:seed` | Fills a local database with clearly labelled synthetic demo data |

## Deploy

The app is a standard Next.js app in `apps/web` and deploys to Vercel with that folder as the project root. Set the variables above in the project settings. `apps/web/vercel.json` schedules the grader once a day; link checks also grade any horizon that has come due.

## Where things are

```text
packages/core   pure logic: X reader, CoinGecko client, coin resolution, classifier,
                grading, stats, verdict rules, proof hash, Solana stamp check
packages/db     schema, migrations and the pipeline (ingest, classify, price, grade)
apps/web        Next.js app: pages, public API, Solana Action routes, stamp button
docs            known limitations
```

## What was reused and what is new

This project starts from CallProof (github.com/toannhu96/callproof), which I built in late November for a different hackathon. That version graded CoinMarketCap Community posts against CoinMarketCap prices and had no Solana part.

**Reused from CallProof:** the grading maths (`grading.ts`), record statistics (`stats.ts`), verdict rules (`verdict.ts`), the receipts idea, the database client and migration runner, and the page layout.

**Built for this hackathon, from 5 December 2026:**

- the X post reader with three sources and fallbacks (`packages/core/src/x/`)
- the CoinGecko client and price provider, including Solana tokens by contract address (`packages/core/src/coingecko/`, `provider.ts`)
- coin resolution from cashtags and mint addresses (`resolve.ts`)
- the Claude classifier, which also picks the coin (`classify.ts`)
- the Solana proof: fingerprint, memo transaction, Solana Action, wallet button and on-chain verification (`proof.ts`, `solana.ts`, `apps/web/src/lib/solana.ts`, `apps/web/src/app/api/actions/`, `stamp-button.tsx`)
- a rewritten schema and pipeline around string coin ids and a provider interface, a new visual design, and new unit, database and end-to-end tests

No CoinMarketCap code or data remains in this repository.

## Limitations

See [docs/limitations.md](docs/limitations.md). The main ones:

- X's free embed endpoints are undocumented and may change. The X API is the fallback when a token is set.
- Listed coins have hourly price history, so they get no 1-hour grade.
- A Solana token's price is one pool's price, not a market-wide average.
- CoinGecko has no historical liquidity data, so whether a position could have been exited at the graded price is not checked.
- The classifier's thresholds are provisional; they have not yet been fitted to a hand-labelled sample.
- A stamp proves what a post said and when it was stamped. It does not prove the stamper wrote the post.

## Screenshots

Taken from the live app.

**Home: check a call, and the most-liked vs most-right comparison**

![Home page](docs/screenshots/home.png)

**A call page: the post, the verdict and the graded outcome at each horizon**

![Call page](docs/screenshots/call.png)

**Proof on Solana and the receipts behind every number**

![Solana proof and receipts](docs/screenshots/proof-and-receipts.png)

**Leaderboard: does popularity track accuracy?**

![Leaderboard](docs/screenshots/leaderboard.png)

## Licence and credits

Not affiliated with CoinGecko, GeckoTerminal, X or Solana. Nothing here is investment advice.
