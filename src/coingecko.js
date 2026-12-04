/**
 * Data layer — CoinGecko public API + GeckoTerminal on-chain API.
 * No API key required. Free-tier friendly: sequential calls with a small
 * delay between them, one retry on 429/5xx with backoff.
 */
"use strict";

const CG_BASE = "https://api.coingecko.com/api/v3";
const GT_BASE = "https://api.geckoterminal.com/api/v2";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, label) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { Accept: "application/json", "User-Agent": "SolanaScope/1.0 (hackathon demo)" },
      });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) {
        const wait = attempt * 5000;
        console.error(`  [${label}] HTTP ${res.status}, retrying in ${wait / 1000}s (attempt ${attempt}/3)…`);
        await sleep(wait);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      return await res.json();
    } catch (err) {
      clearTimeout(timer);
      if (attempt === 3) throw new Error(`[${label}] ${err.message} — ${url}`);
      await sleep(attempt * 2000);
    }
  }
}

const isAddress = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s || "");

async function getCoin(id) {
  return fetchJson(
    `${CG_BASE}/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=true&community_data=true&developer_data=false&sparkline=false`,
    "coingecko coin"
  );
}

async function getMarketChart(id, days = 30) {
  return fetchJson(
    `${CG_BASE}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`,
    "coingecko chart"
  );
}

async function getTokenByAddress(address) {
  const json = await fetchJson(
    `${GT_BASE}/networks/solana/tokens/${address}?include=top_pools`,
    "geckoterminal token"
  );
  return json.data;
}

async function getTokenPools(address) {
  const json = await fetchJson(
    `${GT_BASE}/networks/solana/tokens/${address}/pools?page=1`,
    "geckoterminal pools"
  );
  return json.data || [];
}

/**
 * Resolve any user input (CoinGecko id like "bonk" or a Solana mint address)
 * into one assembled metrics object for the engine.
 */
async function investigate(input) {
  const steps = [];
  let address = null;
  let coin = null;
  let coingeckoId = null;

  if (isAddress(input)) {
    address = input;
    steps.push(`Input looks like a Solana mint address: ${address}`);
  } else {
    coingeckoId = input.toLowerCase().trim();
    steps.push(`Looking up CoinGecko coin "${coingeckoId}"…`);
    coin = await getCoin(coingeckoId);
    await sleep(1200);
    address = coin?.platforms?.solana || null;
    if (!address) {
      throw new Error(
        `"${coingeckoId}" is a CoinGecko coin but has no Solana contract address on record — ` +
        `it is not a Solana token. Try a Solana mint address instead.`
      );
    }
    steps.push(`Solana contract: ${address}`);
  }

  steps.push("Fetching on-chain token + pools from GeckoTerminal…");
  const token = await getTokenByAddress(address);
  await sleep(1200);
  const pools = await getTokenPools(address);

  // If we started from an address, try to enrich with the CoinGecko listing.
  if (!coin && token?.attributes?.coingecko_coin_id) {
    coingeckoId = token.attributes.coingecko_coin_id;
    steps.push(`Linked CoinGecko coin "${coingeckoId}" — fetching market data…`);
    try {
      coin = await getCoin(coingeckoId);
      await sleep(1200);
    } catch (e) {
      steps.push(`CoinGecko lookup failed (${e.message}) — continuing with on-chain data only.`);
      coin = null;
    }
  }

  let chart = null;
  if (coin) {
    steps.push("Fetching 30-day price chart…");
    try {
      chart = await getMarketChart(coingeckoId, 30);
    } catch (e) {
      steps.push(`Chart unavailable (${e.message}) — stability score falls back to 24h change.`);
    }
  }

  const attrs = token.attributes || {};
  const poolAttrs = pools.map((p) => p.attributes || {});
  const totalReserve = parseFloat(attrs.total_reserve_in_usd || "0");
  const volume24h = poolAttrs.reduce((a, p) => a + parseFloat(p.volume_usd?.h24 || "0"), 0);
  const createdTimes = poolAttrs
    .map((p) => (p.pool_created_at ? Date.parse(p.pool_created_at) : NaN))
    .filter((t) => !isNaN(t));
  const oldestAgeDays = createdTimes.length
    ? (Date.now() - Math.min(...createdTimes)) / 86400000
    : null;
  const topPoolReserve = poolAttrs.reduce(
    (a, p) => Math.max(a, parseFloat(p.reserve_in_usd || "0")), 0);
  const topPoolShare = totalReserve > 0 ? topPoolReserve / totalReserve : null;

  const md = coin?.market_data || null;
  const links = coin?.links || {};
  const metrics = {
    name: attrs.name || coin?.name || "Unknown",
    symbol: (attrs.symbol || coin?.symbol || "?").toUpperCase(),
    address,
    coingeckoId,
    priceUsd: parseFloat(attrs.price_usd || "0") || (md?.current_price?.usd ?? null),
    fdvUsd: parseFloat(attrs.fdv_usd || "0") || md?.fully_diluted_valuation?.usd || null,
    marketCapUsd: md?.market_cap?.usd ?? null,
    totalReserveUsd: totalReserve,
    volume24hUsd: volume24h,
    poolCount: pools.length,
    oldestPoolAgeDays: oldestAgeDays,
    topPoolShare,
    priceChange24hPct: md?.price_change_percentage_24h ?? null,
    priceChange7dPct: md?.price_change_percentage_7d ?? null,
    athDrawdownPct:
      md?.ath?.usd && md?.current_price?.usd
        ? ((md.ath.usd - md.current_price.usd) / md.ath.usd) * 100
        : null,
    dailyVolPct: null, // filled below from chart
    communityScore: coin?.community_score ?? null,
    hasWebsite: Array.isArray(links.homepage) && links.homepage.some(Boolean),
    hasExplorer: Array.isArray(links.blockchain_site) && links.blockchain_site.some(Boolean),
    hasTwitter: !!links.twitter_screen_name,
    hasDescription: !!(coin?.description?.en || "").trim(),
    circulatingKnown: md?.circulating_supply != null,
    pools: pools.slice(0, 5).map((p) => ({
      name: p.attributes.name,
      dex: p.relationships?.dex?.data?.id || "unknown",
      address: p.attributes.address,
      reserveUsd: Math.round(parseFloat(p.attributes.reserve_in_usd || "0")),
      volume24hUsd: Math.round(parseFloat(p.attributes.volume_usd?.h24 || "0")),
      priceUsd: parseFloat(p.attributes.base_token_price_usd || "0"),
      createdAt: p.attributes.pool_created_at || null,
    })),
    chartPrices: chart?.prices || null,
  };

  return { metrics, steps, fetchedAt: new Date().toISOString() };
}

module.exports = { investigate, isAddress, CG_BASE, GT_BASE };
