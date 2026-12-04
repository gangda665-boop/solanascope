/**
 * Report rendering — Markdown (CLI + saved samples) and JSON.
 * Every number shown comes from the live API response; nothing is invented.
 */
"use strict";

const fmtUsd = (n) => {
  if (n == null || isNaN(n)) return "n/a";
  if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
  if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
  return "$" + n.toFixed(2);
};
const fmtPct = (n) => (n == null || isNaN(n) ? "n/a" : (n > 0 ? "+" : "") + n.toFixed(2) + "%");
const bar = (score) => "#".repeat(Math.round(score / 10)) + "-".repeat(10 - Math.round(score / 10));

function renderMarkdown(input, m, result, fetchedAt) {
  const lines = [];
  lines.push(`# Due-Diligence Report — ${m.name} (${m.symbol})`);
  lines.push("");
  lines.push(`- **Input:** \`${input}\``);
  lines.push(`- **Solana mint:** \`${m.address}\``);
  if (m.coingeckoId) lines.push(`- **CoinGecko:** [${m.coingeckoId}](https://www.coingecko.com/en/coins/${m.coingeckoId})`);
  lines.push(`- **Fetched:** ${fetchedAt}`);
  lines.push("");
  lines.push(`## Verdict — ${result.score}/100 (Grade ${result.grade})`);
  lines.push("");
  lines.push(result.verdict);
  lines.push("");
  lines.push("## Key figures");
  lines.push("");
  lines.push(`| Metric | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| Price | ${m.priceUsd ? "$" + m.priceUsd : "n/a"} |`);
  lines.push(`| Market cap | ${fmtUsd(m.marketCapUsd)} |`);
  lines.push(`| Fully diluted valuation (FDV) | ${fmtUsd(m.fdvUsd)} |`);
  lines.push(`| Total pooled liquidity | ${fmtUsd(m.totalReserveUsd)} |`);
  lines.push(`| 24h volume (all pools) | ${fmtUsd(m.volume24hUsd)} |`);
  lines.push(`| 24h price change | ${fmtPct(m.priceChange24hPct)} |`);
  lines.push(`| 7d price change | ${fmtPct(m.priceChange7dPct)} |`);
  lines.push(`| 30d daily volatility | ${m.dailyVolPct == null ? "n/a" : m.dailyVolPct.toFixed(2) + "%"} |`);
  lines.push(`| Pools tracked | ${m.poolCount} |`);
  lines.push(`| Oldest pool age | ${m.oldestPoolAgeDays == null ? "n/a" : Math.round(m.oldestPoolAgeDays) + " days"} |`);
  lines.push("");
  lines.push("## Score breakdown");
  lines.push("");
  for (const c of result.categories) {
    lines.push(`- **${c.label}** (${c.weight}%) — ${c.score}/100 \`${bar(c.score)}\``);
    lines.push(`  ${c.detail}`);
  }
  lines.push("");
  lines.push("## Risk flags");
  lines.push("");
  if (!result.flags.length) lines.push("No risk flags raised by the rule engine.");
  else for (const f of result.flags) {
    lines.push(`- **[${f.severity.toUpperCase()}] ${f.title}** — ${f.detail}`);
  }
  lines.push("");
  if (m.pools.length) {
    lines.push("## Top liquidity pools");
    lines.push("");
    lines.push(`| Pool | DEX | Liquidity | 24h volume | Created |`);
    lines.push(`|---|---|---|---|---|`);
    for (const p of m.pools) {
      lines.push(`| ${p.name} | ${p.dex} | ${fmtUsd(p.reserveUsd)} | ${fmtUsd(p.volume24hUsd)} | ${p.createdAt ? p.createdAt.slice(0, 10) : "n/a"} |`);
    }
    lines.push("");
  }
  lines.push("## Watchlist");
  lines.push("");
  lines.push("- Re-run this report before any decision — liquidity and volume move fast.");
  if (result.flags.some((f) => f.severity === "high"))
    lines.push("- High-severity flags are present: verify the token contract independently and check for unlock schedules.");
  lines.push("- Cross-check the mint address on Solscan before interacting with the token.");
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push("Price, market and on-chain data by [CoinGecko](https://www.coingecko.com/) — " +
    "CoinGecko API and GeckoTerminal. SolanaScope is a rule-based research tool, not investment advice.");
  return lines.join("\n");
}

module.exports = { renderMarkdown, fmtUsd, fmtPct, bar };
