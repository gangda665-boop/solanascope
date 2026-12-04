/**
 * SolanaScope — rule-based due-diligence engine (NO LLM, NO paid API).
 *
 * The same file is used by the Node CLI (require) and by the static web demo
 * (script tag). One implementation, one set of rules — the score you see on
 * the web is exactly the score the CLI computes.
 *
 * Input: a metrics object assembled from CoinGecko + GeckoTerminal data.
 * Output: { score, grade, verdict, categories, flags, metrics }
 *
 * All thresholds are documented in README.md ("How the score works").
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SolanaScopeEngine = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Piecewise-linear score: value -> score between points [[value, score], ...]
  function scale(value, points) {
    if (value == null || isNaN(value)) return null;
    if (value <= points[0][0]) return points[0][1];
    for (var i = 1; i < points.length; i++) {
      if (value <= points[i][0]) {
        var x0 = points[i - 1][0], y0 = points[i - 1][1];
        var x1 = points[i][0], y1 = points[i][1];
        return y0 + ((y1 - y0) * (value - x0)) / (x1 - x0);
      }
    }
    return points[points.length - 1][1];
  }

  function stdDev(values) {
    if (!values || values.length < 2) return null;
    var mean = values.reduce(function (a, b) { return a + b; }, 0) / values.length;
    var sq = values.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0);
    return Math.sqrt(sq / (values.length - 1));
  }

  // Daily log-returns (%) from a CoinGecko market_chart prices array.
  // CoinGecko returns hourly points for a 30-day chart, so first collapse
  // to one (last) price per UTC day — otherwise "daily" volatility would
  // be understated roughly 5x.
  function dailyVolatility(prices) {
    if (!prices || prices.length < 5) return null;
    var byDay = {};
    prices.forEach(function (pt) {
      byDay[new Date(pt[0]).toISOString().slice(0, 10)] = pt[1];
    });
    var days = Object.keys(byDay).sort().map(function (d) { return byDay[d]; });
    if (days.length < 5) return null;
    prices = days.map(function (p, i) { return [i, p]; });
    var rets = [];
    for (var i = 1; i < prices.length; i++) {
      var p0 = prices[i - 1][1], p1 = prices[i][1];
      if (p0 > 0 && p1 > 0) rets.push(Math.log(p1 / p0) * 100);
    }
    return stdDev(rets);
  }

  function gradeFor(score) {
    if (score >= 80) return "A";
    if (score >= 65) return "B";
    if (score >= 50) return "C";
    if (score >= 35) return "D";
    return "F";
  }

  function verdictFor(score) {
    if (score >= 80) return "Strong profile — deep liquidity, active trading and a mature market footprint.";
    if (score >= 65) return "Solid profile — tradable with normal care; check the flags below before sizing a position.";
    if (score >= 50) return "Mixed profile — usable, but at least one structural weakness needs attention.";
    if (score >= 35) return "Weak profile — thin or young market; treat as high-risk and verify everything independently.";
    return "Very weak profile — most diligence checks fail. Do not rely on this token without deep independent verification.";
  }

  /**
   * m = {
   *   name, symbol, address, coingeckoId (nullable),
   *   priceUsd, fdvUsd, marketCapUsd (nullable), totalReserveUsd,
   *   volume24hUsd, poolCount, oldestPoolAgeDays (nullable), topPoolShare (0..1, nullable),
   *   priceChange24hPct, priceChange7dPct (nullable), athDrawdownPct (nullable),
   *   dailyVolPct (nullable), communityScore (0..100, nullable),
   *   hasWebsite, hasExplorer, hasTwitter, hasDescription, circulatingKnown
   * }
   */
  function analyze(m) {
    var categories = [];
    var flags = [];

    // ---- 1. Liquidity (25%) ---------------------------------------------
    var liq = m.totalReserveUsd || 0;
    var liqScore = scale(liq, [[0, 5], [10000, 25], [50000, 50], [250000, 75], [1000000, 90], [10000000, 100]]);
    categories.push({
      key: "liquidity", weight: 25, score: Math.round(liqScore),
      label: "Liquidity depth",
      detail: "Total pooled reserves $" + Math.round(liq).toLocaleString("en-US") +
        " across " + (m.poolCount || 0) + " pool(s)."
    });
    if (liq < 50000) flags.push({ severity: "high", title: "Thin liquidity", detail: "Total reserves under $50k — large orders will move the price sharply and exits may be costly." });
    else if (liq < 250000) flags.push({ severity: "medium", title: "Modest liquidity", detail: "Reserves under $250k — fine for small sizes, slippage grows quickly with order size." });
    if (m.topPoolShare != null && m.topPoolShare > 0.8 && (m.poolCount || 0) > 1)
      flags.push({ severity: "low", title: "Liquidity concentrated in one pool", detail: Math.round(m.topPoolShare * 100) + "% of reserves sit in a single pool." });

    // ---- 2. Trading activity (20%) --------------------------------------
    var vol = m.volume24hUsd || 0;
    var turnover = m.fdvUsd > 0 ? vol / m.fdvUsd : 0;
    var volScore = scale(vol, [[0, 5], [10000, 30], [100000, 55], [1000000, 80], [10000000, 100]]);
    var turnScore = scale(turnover * 100, [[0, 20], [1, 50], [5, 80], [15, 100]]);
    var actScore = Math.round(volScore * 0.6 + turnScore * 0.4);
    categories.push({
      key: "activity", weight: 20, score: actScore,
      label: "Trading activity",
      detail: "24h volume $" + Math.round(vol).toLocaleString("en-US") +
        " (" + (turnover * 100).toFixed(2) + "% of FDV turns over per day)."
    });
    if (vol < 10000) flags.push({ severity: "medium", title: "Very low trading volume", detail: "Under $10k traded in 24h — the market may be effectively dormant." });
    else if (turnover < 0.01) flags.push({ severity: "low", title: "Low turnover", detail: "Less than 1% of FDV trades per day — price discovery is slow." });

    // ---- 3. Market maturity (20%) ---------------------------------------
    var fdv = m.fdvUsd || 0;
    var sizeScore = scale(fdv, [[0, 10], [1000000, 40], [10000000, 60], [100000000, 80], [1000000000, 100]]);
    var ageScore = m.oldestPoolAgeDays == null ? 50
      : scale(m.oldestPoolAgeDays, [[0, 10], [7, 35], [30, 60], [180, 85], [365, 100]]);
    var matScore = Math.round(sizeScore * 0.6 + ageScore * 0.4);
    categories.push({
      key: "maturity", weight: 20, score: matScore,
      label: "Market maturity",
      detail: "FDV $" + Math.round(fdv).toLocaleString("en-US") +
        (m.oldestPoolAgeDays == null ? "; oldest pool age unknown."
          : "; oldest pool " + Math.round(m.oldestPoolAgeDays) + " days old.")
    });
    if (m.oldestPoolAgeDays != null && m.oldestPoolAgeDays < 7)
      flags.push({ severity: "high", title: "Very new market", detail: "Oldest liquidity pool is under 7 days old — no track record to judge." });
    else if (m.oldestPoolAgeDays != null && m.oldestPoolAgeDays < 30)
      flags.push({ severity: "medium", title: "Young market", detail: "Oldest pool is under 30 days old." });
    if (m.marketCapUsd && fdv > 0 && fdv / m.marketCapUsd > 3)
      flags.push({ severity: "medium", title: "Low circulating supply", detail: "FDV is " + (fdv / m.marketCapUsd).toFixed(1) + "x market cap — most supply is locked/vesting and future unlocks can dilute holders." });

    // ---- 4. Price stability (15%) ---------------------------------------
    var volPct = m.dailyVolPct;
    var stabScore;
    if (volPct == null) {
      var chg = Math.abs(m.priceChange24hPct || 0);
      stabScore = scale(chg, [[0, 90], [5, 75], [15, 55], [25, 35], [50, 15]]);
    } else {
      stabScore = scale(volPct, [[0, 95], [2, 85], [5, 65], [10, 40], [20, 15]]);
    }
    categories.push({
      key: "stability", weight: 15, score: Math.round(stabScore),
      label: "Price stability",
      detail: volPct == null
        ? "24h price change " + (m.priceChange24hPct == null ? "n/a" : m.priceChange24hPct.toFixed(2) + "%") + " (no 30-day chart available)."
        : "30-day daily volatility " + volPct.toFixed(2) + "% (std. dev. of daily log returns)."
    });
    if (Math.abs(m.priceChange24hPct || 0) > 25)
      flags.push({ severity: "medium", title: "Extreme 24h move", detail: "Price moved " + m.priceChange24hPct.toFixed(1) + "% in 24h — short-term risk is elevated." });
    if (m.athDrawdownPct != null && m.athDrawdownPct > 90)
      flags.push({ severity: "low", title: "Down sharply from all-time high", detail: "Currently " + m.athDrawdownPct.toFixed(0) + "% below its all-time high." });

    // ---- 5. Transparency (20%) ------------------------------------------
    var checks = [m.hasWebsite, m.hasExplorer, m.hasTwitter, m.hasDescription, m.circulatingKnown, !!m.coingeckoId];
    var done = checks.filter(Boolean).length;
    var transScore = Math.round((done / checks.length) * 70 + (m.communityScore || 0) * 0.3);
    categories.push({
      key: "transparency", weight: 20, score: transScore,
      label: "Transparency",
      detail: done + " of " + checks.length + " public-information checks present" +
        (m.communityScore != null ? "; CoinGecko community score " + m.communityScore.toFixed(0) + "/100." : ".") +
        (m.coingeckoId ? "" : " Token is not listed on CoinGecko — only on-chain data was available.")
    });
    if (!m.coingeckoId)
      flags.push({ severity: "low", title: "Not listed on CoinGecko", detail: "No CoinGecko coin page — market-cap, community and historical data are unavailable, so this report relies on on-chain data only." });
    if (!m.hasWebsite && !m.hasTwitter)
      flags.push({ severity: "low", title: "No public project links", detail: "Neither a website nor a social account could be found — harder to verify who is behind the token." });

    var score = Math.round(categories.reduce(function (acc, c) { return acc + (c.score * c.weight) / 100; }, 0));
    var severityRank = { high: 0, medium: 1, low: 2 };
    flags.sort(function (a, b) { return severityRank[a.severity] - severityRank[b.severity]; });

    return {
      score: score,
      grade: gradeFor(score),
      verdict: verdictFor(score),
      categories: categories,
      flags: flags,
      metrics: {
        liquidityUsd: liq, volume24hUsd: vol, turnoverPct: +(turnover * 100).toFixed(2),
        fdvUsd: fdv, marketCapUsd: m.marketCapUsd || null,
        poolCount: m.poolCount || 0, oldestPoolAgeDays: m.oldestPoolAgeDays == null ? null : Math.round(m.oldestPoolAgeDays),
        topPoolShare: m.topPoolShare == null ? null : +m.topPoolShare.toFixed(3),
        priceChange24hPct: m.priceChange24hPct == null ? null : +m.priceChange24hPct.toFixed(2),
        priceChange7dPct: m.priceChange7dPct == null ? null : +m.priceChange7dPct.toFixed(2),
        dailyVolPct: volPct == null ? null : +volPct.toFixed(2),
        athDrawdownPct: m.athDrawdownPct == null ? null : +m.athDrawdownPct.toFixed(1),
        communityScore: m.communityScore == null ? null : +m.communityScore.toFixed(0)
      }
    };
  }

  return { analyze: analyze, gradeFor: gradeFor, dailyVolatility: dailyVolatility };
});
