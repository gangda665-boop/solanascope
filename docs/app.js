/* SolanaScope web demo — same rule engine as the CLI (engine.js).
 * Fetches live data client-side from the CoinGecko API + GeckoTerminal.
 * Data by CoinGecko. */
(function () {
  "use strict";
  var CG = "https://api.coingecko.com/api/v3";
  var GT = "https://api.geckoterminal.com/api/v2";

  var $ = function (id) { return document.getElementById(id); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var isAddress = function (s) { return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s || ""); };
  var fmtUsd = function (n) {
    if (n == null || isNaN(n)) return "n/a";
    if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
    if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
    return "$" + n.toFixed(2);
  };
  var fmtPct = function (n) { return n == null || isNaN(n) ? "n/a" : (n > 0 ? "+" : "") + n.toFixed(2) + "%"; };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); };

  function fetchJson(url, label) {
    return fetch(url, { headers: { Accept: "application/json" } }).then(function (res) {
      if (res.status === 429) throw new Error("Rate limited by " + label + " (free tier). Please wait a minute and retry.");
      if (!res.ok) throw new Error(label + " returned HTTP " + res.status);
      return res.json();
    });
  }

  function showStatus(text) {
    $("status").classList.remove("hidden");
    $("statusText").textContent = text;
    $("report").innerHTML = "";
  }
  function showError(msg) {
    $("status").classList.add("hidden");
    $("report").innerHTML = '<div class="card"><div class="error"><b>Could not complete the investigation.</b><br>' + esc(msg) + '</div></div>';
  }

  function render(input, m, result, fetchedAt) {
    var h = [];
    h.push('<div class="card"><div class="score"><div><div class="score-num">' + result.score + '<span style="font-size:1.4rem;color:#94a3b8">/100</span></div>' +
      '<span class="grade grade-' + result.grade + '">' + result.grade + '</span></div>' +
      '<div style="flex:1;min-width:240px"><h2 style="margin:0">' + esc(m.name) + ' (' + esc(m.symbol) + ')</h2>' +
      '<p class="muted" style="margin:4px 0">' + esc(result.verdict) + '</p>' +
      '<p class="muted" style="margin:0;font-size:.8rem">Fetched ' + esc(fetchedAt) + ' · Data by CoinGecko</p></div></div></div>');

    h.push('<div class="card"><h3 style="margin-top:0">Key figures <span class="muted" style="font-weight:400;font-size:.8rem">— Data by CoinGecko</span></h3><table>' +
      "<tr><th>Metric</th><th>Value</th></tr>" +
      "<tr><td>Price</td><td>" + (m.priceUsd ? "$" + m.priceUsd : "n/a") + "</td></tr>" +
      "<tr><td>Market cap</td><td>" + fmtUsd(m.marketCapUsd) + "</td></tr>" +
      "<tr><td>FDV</td><td>" + fmtUsd(m.fdvUsd) + "</td></tr>" +
      "<tr><td>Total pooled liquidity</td><td>" + fmtUsd(m.totalReserveUsd) + "</td></tr>" +
      "<tr><td>24h volume</td><td>" + fmtUsd(m.volume24hUsd) + "</td></tr>" +
      "<tr><td>24h / 7d change</td><td>" + fmtPct(m.priceChange24hPct) + " / " + fmtPct(m.priceChange7dPct) + "</td></tr>" +
      "<tr><td>30d daily volatility</td><td>" + (m.dailyVolPct == null ? "n/a" : m.dailyVolPct.toFixed(2) + "%") + "</td></tr>" +
      "<tr><td>Pools tracked</td><td>" + m.poolCount + "</td></tr>" +
      "<tr><td>Oldest pool</td><td>" + (m.oldestPoolAgeDays == null ? "n/a" : Math.round(m.oldestPoolAgeDays) + " days") + "</td></tr>" +
      "</table></div>");

    h.push('<div class="card"><h3 style="margin-top:0">Score breakdown</h3>');
    result.categories.forEach(function (c) {
      h.push('<div style="margin-bottom:12px"><b>' + esc(c.label) + '</b> (' + c.weight + '%) — <b>' + c.score + '/100</b>' +
        '<div class="bar"><div style="width:' + c.score + '%"></div></div>' +
        '<span class="muted">' + esc(c.detail) + '</span></div>');
    });
    h.push("</div>");

    h.push('<div class="card"><h3 style="margin-top:0">Risk flags</h3>');
    if (!result.flags.length) h.push("<p>No risk flags raised by the rule engine.</p>");
    result.flags.forEach(function (f) {
      h.push('<div class="flag ' + f.severity + '"><b>' + f.severity + '</b> — <b>' + esc(f.title) + '</b><br><span class="muted">' + esc(f.detail) + "</span></div>");
    });
    h.push("</div>");

    if (m.pools.length) {
      h.push('<div class="card"><h3 style="margin-top:0">Top liquidity pools <span class="muted" style="font-weight:400;font-size:.8rem">— Data by CoinGecko (GeckoTerminal)</span></h3><table>' +
        "<tr><th>Pool</th><th>DEX</th><th>Liquidity</th><th>24h volume</th><th>Created</th></tr>");
      m.pools.forEach(function (p) {
        h.push("<tr><td>" + esc(p.name) + "</td><td>" + esc(p.dex) + "</td><td>" + fmtUsd(p.reserveUsd) + "</td><td>" + fmtUsd(p.volume24hUsd) + "</td><td>" + esc((p.createdAt || "n/a").slice(0, 10)) + "</td></tr>");
      });
      h.push("</table></div>");
    }

    h.push('<div class="card"><h3 style="margin-top:0">Watchlist</h3><ul class="muted">' +
      "<li>Re-run this report before any decision — liquidity and volume move fast.</li>" +
      (result.flags.some(function (f) { return f.severity === "high"; })
        ? "<li>High-severity flags are present: verify the token contract independently and check for unlock schedules.</li>" : "") +
      "<li>Cross-check the mint address on Solscan before interacting with the token.</li></ul>" +
      '<p class="muted" style="font-size:.8rem">Mint: <code>' + esc(m.address) + "</code>" +
      (m.coingeckoId ? ' · <a href="https://www.coingecko.com/en/coins/' + esc(m.coingeckoId) + '">CoinGecko page</a>' : "") +
      "</p></div>");

    $("status").classList.add("hidden");
    $("report").innerHTML = h.join("");
  }

  function investigate(input) {
    var address = null, coin = null, coingeckoId = null;
    var chain = Promise.resolve();
    if (isAddress(input)) {
      address = input;
    } else {
      coingeckoId = input.toLowerCase().trim();
      chain = chain.then(function () {
        showStatus('Looking up CoinGecko coin "' + coingeckoId + '"…');
        return fetchJson(CG + "/coins/" + encodeURIComponent(coingeckoId) + "?localization=false&tickers=false&market_data=true&community_data=true&developer_data=false&sparkline=false", "CoinGecko");
      }).then(function (c) {
        coin = c;
        address = (coin.platforms && coin.platforms.solana) || null;
        if (!address) throw new Error('"' + coingeckoId + '" has no Solana contract address on CoinGecko — it is not a Solana token. Try a Solana mint address instead.');
      });
    }
    var token, pools;
    chain = chain.then(function () {
      showStatus("Fetching on-chain token & pools from GeckoTerminal…");
      return fetchJson(GT + "/networks/solana/tokens/" + address + "?include=top_pools", "GeckoTerminal");
    }).then(function (j) { token = j.data; return sleep(800); })
    .then(function () { return fetchJson(GT + "/networks/solana/tokens/" + address + "/pools?page=1", "GeckoTerminal"); })
    .then(function (j) { pools = j.data || []; return sleep(800); })
    .then(function () {
      if (!coin && token.attributes.coingecko_coin_id) {
        coingeckoId = token.attributes.coingecko_coin_id;
        showStatus('Linked CoinGecko coin "' + coingeckoId + '" — fetching market data…');
        return fetchJson(CG + "/coins/" + encodeURIComponent(coingeckoId) + "?localization=false&tickers=false&market_data=true&community_data=true&developer_data=false&sparkline=false", "CoinGecko")
          .then(function (c) { coin = c; }).catch(function () { coin = null; });
      }
    })
    .then(function () {
      if (!coin) return null;
      showStatus("Fetching 30-day price chart…");
      return fetchJson(CG + "/coins/" + encodeURIComponent(coingeckoId) + "/market_chart?vs_currency=usd&days=30", "CoinGecko").catch(function () { return null; });
    })
    .then(function (chart) {
      var attrs = token.attributes || {};
      var poolAttrs = pools.map(function (p) { return p.attributes || {}; });
      var totalReserve = parseFloat(attrs.total_reserve_in_usd || "0");
      var volume24h = poolAttrs.reduce(function (a, p) { return a + parseFloat((p.volume_usd && p.volume_usd.h24) || "0"); }, 0);
      var created = poolAttrs.map(function (p) { return p.pool_created_at ? Date.parse(p.pool_created_at) : NaN; }).filter(function (t) { return !isNaN(t); });
      var oldest = created.length ? (Date.now() - Math.min.apply(null, created)) / 86400000 : null;
      var topReserve = poolAttrs.reduce(function (a, p) { return Math.max(a, parseFloat(p.reserve_in_usd || "0")); }, 0);
      var md = (coin && coin.market_data) || null;
      var links = (coin && coin.links) || {};
      var m = {
        name: attrs.name || (coin && coin.name) || "Unknown",
        symbol: (attrs.symbol || (coin && coin.symbol) || "?").toUpperCase(),
        address: address, coingeckoId: coingeckoId,
        priceUsd: parseFloat(attrs.price_usd || "0") || (md && md.current_price && md.current_price.usd),
        fdvUsd: parseFloat(attrs.fdv_usd || "0") || (md && md.fully_diluted_valuation && md.fully_diluted_valuation.usd) || null,
        marketCapUsd: (md && md.market_cap && md.market_cap.usd) || null,
        totalReserveUsd: totalReserve, volume24hUsd: volume24h,
        poolCount: pools.length, oldestPoolAgeDays: oldest,
        topPoolShare: totalReserve > 0 ? topReserve / totalReserve : null,
        priceChange24hPct: (md && md.price_change_percentage_24h) || null,
        priceChange7dPct: (md && md.price_change_percentage_7d) || null,
        athDrawdownPct: (md && md.ath && md.ath.usd && md.current_price && md.current_price.usd)
          ? ((md.ath.usd - md.current_price.usd) / md.ath.usd) * 100 : null,
        dailyVolPct: (chart && chart.prices) ? SolanaScopeEngine.dailyVolatility(chart.prices) : null,
        communityScore: (coin && coin.community_score) || null,
        hasWebsite: Array.isArray(links.homepage) && links.homepage.some(Boolean),
        hasExplorer: Array.isArray(links.blockchain_site) && links.blockchain_site.some(Boolean),
        hasTwitter: !!links.twitter_screen_name,
        hasDescription: !!((coin && coin.description && coin.description.en) || "").trim(),
        circulatingKnown: !!(md && md.circulating_supply != null),
        pools: pools.slice(0, 5).map(function (p) { return {
          name: p.attributes.name,
          dex: (p.relationships && p.relationships.dex && p.relationships.dex.data && p.relationships.dex.data.id) || "unknown",
          reserveUsd: Math.round(parseFloat(p.attributes.reserve_in_usd || "0")),
          volume24hUsd: Math.round(parseFloat((p.attributes.volume_usd && p.attributes.volume_usd.h24) || "0")),
          createdAt: p.attributes.pool_created_at || null
        }; })
      };
      render(input, m, SolanaScopeEngine.analyze(m), new Date().toISOString());
    })
    .catch(function (err) { showError(err.message); });
    return chain;
  }

  window.runInvestigation = function () {
    var input = $("tokenInput").value.trim();
    if (!input) { showError("Enter a CoinGecko id (e.g. bonk) or a Solana mint address."); return; }
    $("runBtn").disabled = true;
    showStatus("Starting investigation…");
    investigate(input).finally(function () { $("runBtn").disabled = false; });
  };
  window.setAndRun = function (v) { $("tokenInput").value = v; window.runInvestigation(); };
  $("tokenInput").addEventListener("keydown", function (e) { if (e.key === "Enter") window.runInvestigation(); });
})();
