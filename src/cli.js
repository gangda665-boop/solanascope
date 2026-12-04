#!/usr/bin/env node
/**
 * SolanaScope CLI — Solana token due-diligence agent.
 *
 *   node src/cli.js <coin-id-or-mint-address> [--json] [--out <dir>]
 *
 * Examples:
 *   node src/cli.js bonk
 *   node src/cli.js DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 --out examples
 *
 * Data: CoinGecko public API + GeckoTerminal on-chain API (no key needed).
 * Scoring: local rule engine in docs/engine.js — no LLM, no paid service.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { investigate } = require("./coingecko");
const engine = require("../docs/engine");
const { renderMarkdown } = require("./report");

async function main() {
  const args = process.argv.slice(2);
  const input = args.find((a) => !a.startsWith("--"));
  const wantJson = args.includes("--json");
  const outIdx = args.indexOf("--out");
  const outDir = outIdx >= 0 ? args[outIdx + 1] : null;

  if (!input || input === "--help" || input === "-h") {
    console.log("Usage: node src/cli.js <coingecko-id | solana-mint-address> [--json] [--out <dir>]");
    console.log("Example: node src/cli.js bonk --out examples");
    process.exit(input ? 0 : 1);
  }

  console.log(`SolanaScope — investigating "${input}"`);
  const { metrics, steps, fetchedAt } = await investigate(input);
  for (const s of steps) console.log("  " + s);

  // 30-day volatility from the market chart (if available).
  metrics.dailyVolPct = metrics.chartPrices
    ? engine.dailyVolatility(metrics.chartPrices)
    : null;
  const chart = metrics.chartPrices;
  delete metrics.chartPrices;

  const result = engine.analyze(metrics);

  if (wantJson) {
    console.log(JSON.stringify({ input, fetchedAt, token: metrics, result }, null, 2));
  } else {
    console.log("");
    console.log(renderMarkdown(input, metrics, result, fetchedAt));
  }

  if (outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    const slug = (metrics.coingeckoId || metrics.symbol || "token").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const mdPath = path.join(outDir, `${slug}.md`);
    const jsonPath = path.join(outDir, `${slug}.json`);
    fs.writeFileSync(mdPath, renderMarkdown(input, metrics, result, fetchedAt) + "\n");
    fs.writeFileSync(jsonPath, JSON.stringify({ input, fetchedAt, token: metrics, result }, null, 2) + "\n");
    console.log(`\nSaved ${mdPath}`);
    console.log(`Saved ${jsonPath}`);
  }
}

main().catch((err) => {
  console.error("\nError: " + err.message);
  process.exit(1);
});
