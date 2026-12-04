# SolanaScope — Solana Token Due-Diligence Agent

> **A rule-based agent that investigates any Solana token with live CoinGecko data
> and returns a structured due-diligence report: a 0–100 score, a grade, and risk flags.**
> Built for the **CoinGecko × Superteam "Long Tail" hackathon — AI Agents track** (Dec 2026).

![Demo home](screenshots/demo-home.png)
![BONK report](screenshots/demo-bonk.png)
![CLI report](screenshots/cli-bonk.png)

No sign-up, no wallet, no paid API, no LLM. The "intelligence" is a transparent
rule engine: every point of the score can be traced to a public data point.
Research only — **not investment advice**.

## Try it

**Web demo** (static page, runs entirely in your browser):
[https://gangda665-boop.github.io/longtail-ai-agents/](https://gangda665-boop.github.io/longtail-ai-agents/)

Paste a CoinGecko id (`bonk`) or a Solana mint address
(`DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`) and click **Investigate**.
Or try the one-click examples: BONK, JUP, wSOL.

**CLI** — the same engine, same scores:

```bash
node src/cli.js bonk
node src/cli.js JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN --out examples
```

No dependencies, no build step, Node ≥ 18.

## What the agent does

1. **Resolve** — a CoinGecko id is mapped to its Solana mint address
   (`/coins/{id}` → `platforms.solana`); a mint address is used directly.
2. **Fetch** — token + top pools from GeckoTerminal
   (`/networks/solana/tokens/{address}`, `…/pools`); market data, community
   score, links and a 30-day price chart from the CoinGecko API
   (`/coins/{id}`, `/coins/{id}/market_chart`).
3. **Score** — a local rule engine grades the token A–F and raises risk flags.
4. **Report** — Markdown (CLI) or an interactive page (web demo) with the
   score breakdown, key figures, top pools and a watchlist.

## How the score works

| Category | Weight | What it measures |
|---|---|---|
| Liquidity depth | 25% | Total pooled reserves + pool count |
| Trading activity | 20% | 24h volume + turnover vs FDV |
| Market maturity | 20% | FDV size + age of the oldest pool |
| Price stability | 15% | 30-day daily volatility (std. dev. of daily log returns) |
| Transparency | 20% | Public links, description, CoinGecko listing, community score |

Grades: **A** ≥ 80 · **B** ≥ 65 · **C** ≥ 50 · **D** ≥ 35 · **F** < 35.

Risk flags (examples): thin liquidity (< $50k reserves), very new market
(oldest pool < 7 days), low circulating supply (FDV > 3× market cap),
extreme 24h move (> 25%), not listed on CoinGecko, liquidity concentrated
in a single pool. Every threshold is visible in `docs/engine.js` — the one
file shared by the CLI and the web demo, so both always agree.

## Sample reports (real API data, 2026-12-04)

| Token | Score | Report |
|---|---|---|
| BONK | 77/100 (B) | [examples/bonk.md](examples/bonk.md) |
| JUP | 79/100 (B) | [examples/jupiter-exchange-solana.md](examples/jupiter-exchange-solana.md) |
| wSOL | 87/100 (A) | [examples/wrapped-solana.md](examples/wrapped-solana.md) |

## How CoinGecko API is used

CoinGecko data is the core of every report — the agent has no other data source:

- **CoinGecko API** (`api.coingecko.com/api/v3`): `/coins/{id}` resolves an id to
  its Solana mint and supplies market cap, FDV, 24h/7d price changes, ATH,
  circulating supply, community score, website/explorer/social links and the
  description; `/coins/{id}/market_chart` supplies the 30-day price history
  behind the volatility metric. Every "Key figures" value on the demo page and
  in the CLI report comes from these endpoints.
- **GeckoTerminal** (`api.geckoterminal.com/api/v2`, CoinGecko's on-chain API):
  `/networks/solana/tokens/{address}` supplies price, FDV, total reserves and
  the linked CoinGecko coin id; `…/tokens/{address}/pools` supplies per-pool
  liquidity, 24h volume, DEX and creation date — the raw material for the
  liquidity, activity and maturity scores.

All data displays carry a **"Data by CoinGecko"** attribution (page footer,
report footer, and the key-figures/pools sections). No API key is required;
the public endpoints are used within their free rate limits (sequential calls,
small delays, retry with backoff on 429).

## How Solana is used

The agent is Solana-only by design:

- Input is a **Solana mint address** or a CoinGecko coin that maps to one;
  non-Solana coins are rejected with an explanation.
- Liquidity, volume and pool age are read from **Solana DEX pools**
  (Raydium, Orca, Meteora, …) via GeckoTerminal's `solana` network endpoints.
- The report links the mint to Solscan for independent verification.

## Project structure

```
├── docs/            # static web demo (GitHub Pages) — index.html, app.js
│   └── engine.js    # the scoring engine, shared with the CLI
├── src/
│   ├── cli.js       # CLI entry point
│   ├── coingecko.js # CoinGecko + GeckoTerminal client
│   └── report.js    # Markdown report renderer
├── examples/        # sample reports from real API data
├── screenshots/     # demo screenshots
└── package.json     # zero dependencies
```

## Limitations (honest)

- The free CoinGecko tier rate-limits aggressively; investigating many tokens
  in a row can hit 429 — the agent waits and retries, or you can add an
  optional `COINGECKO_API_KEY` (see `.env.example`).
- Holder concentration is **not** scored: no free public endpoint reliably
  exposes it, and the agent never invents data it cannot fetch.
- Scores describe the market, not the project: a well-run project can score
  low while young, and a high score is not an endorsement.

## License

MIT — see [LICENSE](LICENSE).
