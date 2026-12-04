"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "0.0.0.0";
const BASE = "https://api.dexscreener.com";
const PUBLIC_DIR = path.resolve(__dirname, "public");
const DATA_DIR = path.resolve(process.env.JIMI_DATA_DIR || path.join(__dirname, "data"));
const CONFIG_FILE = path.join(DATA_DIR, "config.json");
const REWARDS_FILE = path.join(DATA_DIR, "rewards.json");
const REWARD_TASKS = Object.freeze([
  { id: "instagram_post", platform: "instagram", type: "post", label: "Instagram post", reward: 30, hosts: ["instagram.com", "www.instagram.com"] },
  { id: "instagram_story", platform: "instagram", type: "story", label: "Instagram story", reward: 15, hosts: ["instagram.com", "www.instagram.com"] },
  { id: "x_post", platform: "x", type: "post", label: "X post", reward: 20, hosts: ["x.com", "www.x.com", "twitter.com", "www.twitter.com"] },
  { id: "youtube_video", platform: "youtube", type: "video", label: "YouTube video", reward: 50, hosts: ["youtube.com", "www.youtube.com", "youtu.be"] }
]);
const CACHE_MS = 60_000;
let marketCache = { at: 0, value: null };
let marketInFlight = null;
const quoteCache = new Map();
const preparedCache = new Map();
const quoteRate = new Map();
const securityCache = new Map();
const NATIVE_TOKEN = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const KYBER_BASE = "https://aggregator-api.kyberswap.com/bsc/api/v1";
const CLIENT_ID = process.env.JIMI_DEX_CLIENT_ID || "JIMI-DEX";
const GECKO_BASE = "https://api.geckoterminal.com/api/v2";
const BSC_RPC_URL = process.env.BSC_RPC_URL || "https://bsc-dataseed.binance.org/";
const EIP1967_IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const BSC_QUOTE_ASSETS = new Set(["0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c", "0x55d398326f99059ff775485246999027b3197955", "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", "0xe9e7cea3dedca5984780bafc599bd69add087d56", "0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c"]);

function readConfig() {
  const defaults = { protocolFeeBps: 20, treasuryAddress: "", jimiTokenAddress: "", chainId: 56, swapsEnabled: true, updatedAt: null };
  try { return { ...defaults, ...JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) }; }
  catch { return defaults; }
}
function swapsEnabled() {
  if (String(process.env.JIMI_ENABLE_SWAPS || "").toLowerCase() === "false") return false;
  return readConfig().swapsEnabled === true || process.env.JIMI_ENABLE_SWAPS === "true";
}
function writeConfig(config) {
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  const temp = CONFIG_FILE + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(temp, CONFIG_FILE);
}
function send(res, status, data) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(JSON.stringify(data));
}
function readBody(req, max = 16_384) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => { body += chunk; if (body.length > max) { reject(new Error("Request body too large")); req.destroy(); } });
    req.on("end", () => { try { resolve(JSON.parse(body || "{}")); } catch { reject(new Error("Invalid JSON")); } });
    req.on("error", reject);
  });
}
async function json(url) {
  const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`Market provider HTTP ${r.status}`);
  return r.json();
}
async function bscRpc(method, params) {
  const r = await fetch(BSC_RPC_URL, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`BSC RPC HTTP ${r.status}`);
  const data = await r.json();
  if (data.error) throw new Error(data.error.message || "BSC RPC request failed");
  return data.result;
}
function decodeAbiString(value) {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]+$/.test(value)) return null;
  const hex = value.slice(2);
  try {
    if (hex.length === 64) return Buffer.from(hex, "hex").toString("utf8").replace(/\0+$/g, "").trim() || null;
    const offset = Number(BigInt("0x" + hex.slice(0, 64))) * 2;
    const length = Number(BigInt("0x" + hex.slice(offset, offset + 64)));
    if (!Number.isSafeInteger(length) || length < 0 || length > 256) return null;
    return Buffer.from(hex.slice(offset + 64, offset + 64 + length * 2), "hex").toString("utf8") || null;
  } catch { return null; }
}
function decodeAbiUint(value) {
  try { return typeof value === "string" && /^0x[0-9a-fA-F]+$/.test(value) ? BigInt(value) : null; } catch { return null; }
}
async function geckoJson(url) {
  const r = await fetch(url, { headers: { accept: "application/json;version=20230203" }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`GeckoTerminal HTTP ${r.status}`);
  return r.json();
}
function shapeGeckoNewPools(payload, boostSet = new Set(), source = "GeckoTerminal new pool") {
  const included = new Map((payload?.included || []).filter(x => x.type === "token").map(x => [x.id, x.attributes || {}]));
  return (payload?.data || []).map(pool => {
    const a = pool.attributes || {};
    const baseId = pool.relationships?.base_token?.data?.id;
    const quoteId = pool.relationships?.quote_token?.data?.id;
    const base = included.get(baseId) || {};
    const quote = included.get(quoteId) || {};
    const baseAddress = String(base.address || baseId?.split("_").slice(1).join("_") || "");
    const quoteAddress = String(quote.address || quoteId?.split("_").slice(1).join("_") || "");
    const useQuote = BSC_QUOTE_ASSETS.has(baseAddress.toLowerCase()) && quoteAddress && !BSC_QUOTE_ASSETS.has(quoteAddress.toLowerCase());
    const token = useQuote ? quote : base;
    const address = useQuote ? quoteAddress : baseAddress;
    const rawBaseChange = a.price_change_percentage?.h24;
    const baseChange = rawBaseChange == null ? NaN : Number(rawBaseChange);
    const change24h = !Number.isFinite(baseChange) ? null : useQuote ? (baseChange > -100 ? ((1 / (1 + baseChange / 100)) - 1) * 100 : null) : baseChange;
    const liquidityUsd = num(a.reserve_in_usd);
    const volume24h = num(a.volume_usd?.h24);
    const tx = a.transactions?.h24 || {};
    const buys24h = num(tx.buys), sells24h = num(tx.sells);
    const riskFlags = [];
    if (liquidityUsd < 10_000) riskFlags.push("Low/unknown liquidity");
    if (volume24h < 5_000) riskFlags.push("Low/unknown 24h volume");
    if (buys24h + sells24h === 0) riskFlags.push("No 24h trade count");
    if (sells24h === 0 && buys24h > 0) riskFlags.push("No reported sells");
    const pairAddress = a.address || String(pool.id || "").split("_").slice(1).join("_");
    const createdAt = a.pool_created_at || null;
    return {
      chainId: "bsc", dexId: pool.relationships?.dex?.data?.id || "unknown", pairAddress,
      url: pairAddress ? `https://www.geckoterminal.com/bsc/pools/${pairAddress}` : null,
      name: token.name || "Unknown token", symbol: token.symbol || "—", address,
      priceUsd: num(useQuote ? a.quote_token_price_usd : a.base_token_price_usd),
      change24h, liquidityUsd, volume24h, buys24h, sells24h,
      fdv: useQuote ? 0 : num(a.fdv_usd), pairCreatedAt: createdAt, image: token.image_url || null,
      riskFlags, riskLabel: riskFlags.length ? "Needs review" : "Metrics present · verify contract",
      boosted: boostSet.has(address.toLowerCase()), source
    };
  }).filter(x => validAddress(x.address) && !BSC_QUOTE_ASSETS.has(x.address.toLowerCase()));
}
const uniq = xs => [...new Set(xs.filter(Boolean))];
const num = x => Number.isFinite(Number(x)) ? Number(x) : 0;
const validAddress = x => typeof x === "string" && /^0x[a-fA-F0-9]{40}$/.test(x) && x.toLowerCase() !== "0x0000000000000000000000000000000000000000";
const validToken = x => validAddress(x) || (typeof x === "string" && x.toLowerCase() === NATIVE_TOKEN);
const validAmount = x => { if (typeof x !== "string" || !/^[1-9][0-9]{0,77}$/.test(x)) return false; try { return BigInt(x) <= (2n ** 256n - 1n); } catch { return false; } };
function choosePair(pairs) {
  return (pairs || []).filter(p => p.chainId === "bsc" && p.baseToken && p.priceUsd)
    .sort((a, b) => num(b.liquidity?.usd) - num(a.liquidity?.usd))[0];
}
function shapePair(p) {
  const tx = p.txns?.h24 || {};
  const buys = num(tx.buys), sells = num(tx.sells);
  const liquidity = num(p.liquidity?.usd), volume = num(p.volume?.h24);
  const change = Number(p.priceChange?.h24);
  const checks = [];
  if (liquidity < 10_000) checks.push("Low/unknown liquidity");
  if (volume < 5_000) checks.push("Low/unknown 24h volume");
  if (buys + sells === 0) checks.push("No 24h trade count");
  if (sells === 0 && buys > 0) checks.push("No reported sells");
  return {
    chainId: p.chainId, dexId: p.dexId, pairAddress: p.pairAddress, url: p.url,
    name: p.baseToken.name, symbol: p.baseToken.symbol, address: p.baseToken.address,
    priceUsd: num(p.priceUsd), change24h: Number.isFinite(change) ? change : null,
    liquidityUsd: liquidity, volume24h: volume, buys24h: buys, sells24h: sells,
    fdv: num(p.fdv), pairCreatedAt: p.pairCreatedAt || null,
    image: p.info?.imageUrl || null, riskFlags: checks,
    riskLabel: checks.length ? "Needs review" : "Metrics present · verify contract"
  };
}
async function buildMarket() {
  if (marketCache.value && Date.now() - marketCache.at < CACHE_MS) return marketCache.value;
  const providerWarnings = [];
  const [profilesResult, boostsResult, geckoResult, geckoTopResult] = await Promise.allSettled([
    json(`${BASE}/token-profiles/latest/v1`),
    json(`${BASE}/token-boosts/latest/v1`),
    geckoJson(`${GECKO_BASE}/networks/bsc/new_pools?include=base_token,quote_token,dex&page=1`),
    geckoJson(`${GECKO_BASE}/networks/bsc/pools?sort=h24_volume_usd_desc&include=base_token,quote_token,dex&page=1`)
  ]);
  const profiles = profilesResult.status === "fulfilled" ? profilesResult.value : (providerWarnings.push(`DexScreener profiles: ${profilesResult.reason.message}`), []);
  const boosts = boostsResult.status === "fulfilled" ? boostsResult.value : (providerWarnings.push(`DexScreener boosts: ${boostsResult.reason.message}`), []);
  const geckoPayload = geckoResult.status === "fulfilled" ? geckoResult.value : (providerWarnings.push(`GeckoTerminal new pools: ${geckoResult.reason.message}`), null);
  const geckoTopPayload = geckoTopResult.status === "fulfilled" ? geckoTopResult.value : (providerWarnings.push(`GeckoTerminal top pools: ${geckoTopResult.reason.message}`), null);
  const newPoolWarning = geckoResult.status === "rejected" ? geckoResult.reason.message : null;
  const profileList = (profiles || []).filter(x => x.chainId === "bsc");
  const boostList = (boosts || []).filter(x => x.chainId === "bsc");
  const boostSet = new Set(boostList.map(x => String(x.tokenAddress || "").toLowerCase()));
  const geckoNewTokens = geckoPayload ? shapeGeckoNewPools(geckoPayload, boostSet) : [];
  const geckoTopTokens = geckoTopPayload ? shapeGeckoNewPools(geckoTopPayload, boostSet, "GeckoTerminal top pool") : [];
  const addresses = uniq([...profileList, ...boostList].map(x => x.tokenAddress)).slice(0, 60);
  const pairResults = [];
  for (let i = 0; i < addresses.length; i += 30) {
    const group = addresses.slice(i, i + 30);
    try {
      const data = await json(`${BASE}/tokens/v1/bsc/${group.join(",")}`);
      if (Array.isArray(data)) pairResults.push(...data);
    } catch (e) { providerWarnings.push(`DexScreener pair metrics: ${e.message}`); break; }
  }
  const byToken = new Map();
  for (const p of pairResults) {
    const key = (p.baseToken?.address || "").toLowerCase();
    if (!key) continue;
    const prev = byToken.get(key);
    if (!prev || num(p.liquidity?.usd) > num(prev.liquidity?.usd)) byToken.set(key, p);
  }
  const metrics = [...byToken.values()].map(shapePair);
  const profileMap = new Map(profileList.map(x => [String(x.tokenAddress || "").toLowerCase(), x]));
  const combined = [...metrics, ...geckoTopTokens];
  const uniqueTokens = new Map();
  for (const token of combined) {
    const key = token.address.toLowerCase();
    const previous = uniqueTokens.get(key);
    if (!previous || num(token.liquidityUsd) > num(previous.liquidityUsd)) uniqueTokens.set(key, token);
  }
  const merged = [...uniqueTokens.values()].map(m => {
    const p = profileMap.get(m.address.toLowerCase()) || {};
    return { ...m, description: p.description || "", profileUrl: p.url || null, boosted: boostSet.has(m.address.toLowerCase()) || !!m.boosted };
  });
  const gainers = merged.filter(x => x.change24h !== null).sort((a, b) => b.change24h - a.change24h).slice(0, 30);
  const losers = merged.filter(x => x.change24h !== null).sort((a, b) => a.change24h - b.change24h).slice(0, 30);
  const fallbackNewTokens = profileList.map(x => merged.find(y => y.address.toLowerCase() === String(x.tokenAddress || "").toLowerCase()) || {
    chainId: "bsc", name: x.description || "Token profile", symbol: "—", address: x.tokenAddress,
    priceUsd: 0, change24h: null, liquidityUsd: 0, volume24h: 0,
    riskFlags: ["No pair metrics found"], riskLabel: "Unverified", profileUrl: x.url || null, image: x.icon || null
  }).slice(0, 40);
  const newTokens = (geckoNewTokens.length ? geckoNewTokens : fallbackNewTokens).slice(0, 40);
  const alerts = [];
  for (const x of geckoNewTokens.slice(0, 20)) {
    const age = x.pairCreatedAt ? Date.now() - new Date(x.pairCreatedAt).getTime() : Infinity;
    if (age >= 0 && age <= 24 * 60 * 60 * 1000) alerts.push({ type: "new", title: `${x.symbol} new BSC pool detected`, token: x });
  }
  for (const x of merged) {
    if (x.change24h >= 10) alerts.push({ type: "gainer", title: `${x.symbol} up ${x.change24h.toFixed(1)}%`, token: x });
    if (x.change24h <= -10) alerts.push({ type: "loser", title: `${x.symbol} down ${Math.abs(x.change24h).toFixed(1)}%`, token: x });
    if (x.boosted) alerts.push({ type: "boost", title: `${x.symbol} recently boosted`, token: x });
  }
  const value = { updatedAt: new Date().toISOString(), source: "DexScreener + GeckoTerminal", marketCoverage: geckoTopTokens.length ? "GeckoTerminal top-volume pools plus DexScreener discovered tokens" : "DexScreener discovered tokens only; GeckoTerminal top-pool feed unavailable", newTokenSource: geckoNewTokens.length ? "GeckoTerminal new pools" : "DexScreener latest profiles fallback", newTokenWarning: newPoolWarning, providerWarning: providerWarnings.join("; ") || null, tokens: merged, newTokens, gainers, losers, alerts: alerts.slice(0, 60), totalTokens: merged.length };
  marketCache = { at: Date.now(), value };
  return value;
}
async function getMarket() {
  if (marketCache.value && Date.now() - marketCache.at < CACHE_MS) return marketCache.value;
  if (!marketInFlight) marketInFlight = buildMarket().finally(() => { marketInFlight = null; });
  return marketInFlight;
}
function readRewards() {
  try { const data = JSON.parse(fs.readFileSync(REWARDS_FILE, "utf8")); return data && Array.isArray(data.submissions) ? data : { submissions: [] }; }
  catch { return { submissions: [] }; }
}
function writeRewards(data) {
  fs.mkdirSync(path.dirname(REWARDS_FILE), { recursive: true });
  const temp = REWARDS_FILE + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(temp, REWARDS_FILE);
}
function rewardSummary(wallet, data = readRewards()) {
  const mine = data.submissions.filter(x => x.wallet.toLowerCase() === wallet.toLowerCase());
  const approved = mine.filter(x => x.status === "approved").reduce((n, x) => n + x.reward, 0);
  return { wallet, submitted: mine.length, approvedJimi: approved, maxJimi: 115, tasks: REWARD_TASKS.map(t => ({ ...t, status: mine.find(x => x.taskId === t.id)?.status || "available", submissionId: mine.find(x => x.taskId === t.id)?.id || null })) };
}
function validRewardUrl(task, raw) {
  try { const u = new URL(String(raw || "")); return u.protocol === "https:" && task.hosts.includes(u.hostname.toLowerCase()) && u.href.length <= 2048; }
  catch { return false; }
}
function constantTimeEqual(a, b) {
  const aa = Buffer.from(String(a || "")); const bb = Buffer.from(String(b || ""));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
async function handle(req, res) {
  const u = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (req.method === "GET" && u.pathname === "/api/health") return send(res, 200, { ok: true, app: "JIMI DEX", chain: "BSC", version: "0.4.6" });
  if (req.method === "GET" && u.pathname === "/api/rewards") {
    const wallet = u.searchParams.get("wallet") || "";
    if (!validAddress(wallet)) return send(res, 400, { error: "Connect a valid BSC wallet to view campaign eligibility." });
    return send(res, 200, { campaign: "JIMI_ONE_TIME_AIRDROP", oneTime: true, tasks: REWARD_TASKS, summary: rewardSummary(wallet), verification: "pending_platform_api_integration", payoutEnabled: false, note: "Submissions are queued for verification. Automatic social-platform verification and on-chain payout are not enabled in this build." });
  }
  if (req.method === "POST" && u.pathname === "/api/rewards/submit") {
    const body = await readBody(req, 8192);
    const wallet = String(body.wallet || "");
    const task = REWARD_TASKS.find(t => t.id === body.taskId);
    if (!validAddress(wallet)) return send(res, 400, { error: "Connect a valid BSC wallet before submitting." });
    if (!task) return send(res, 400, { error: "Unknown campaign task." });
    if (!validRewardUrl(task, body.contentUrl)) return send(res, 400, { error: "The URL must be a public HTTPS link from the selected social platform." });
    const data = readRewards();
    const mine = data.submissions.filter(x => x.wallet.toLowerCase() === wallet.toLowerCase());
    if (mine.some(x => x.taskId === task.id)) return send(res, 409, { error: "This wallet has already submitted this campaign task. The airdrop is one-time; there is no daily reset." });
    if (data.submissions.some(x => x.contentUrl.toLowerCase() === body.contentUrl.toLowerCase())) return send(res, 409, { error: "This social post URL has already been submitted." });
    const record = { id: crypto.randomUUID(), wallet, taskId: task.id, platform: task.platform, contentUrl: body.contentUrl, reward: task.reward, status: "pending_verification", submittedAt: new Date().toISOString(), verificationMethod: "awaiting_official_platform_api" };
    data.submissions.push(record); writeRewards(data);
    return send(res, 201, { ok: true, submission: record, summary: rewardSummary(wallet, data), note: "Recorded for verification only. No tokens have been sent." });
  }
  if (req.method === "POST" && u.pathname === "/api/wallet/rpc") {
    const body = await readBody(req, 4096);
    const method = body.method;
    const params = body.params;
    if (method === "eth_getBalance") {
      if (!Array.isArray(params) || params.length !== 2 || !validAddress(params[0]) || params[1] !== "latest")
        return send(res, 400, { error: "Invalid BNB balance request." });
    } else if (method === "eth_call") {
      const call = Array.isArray(params) ? params[0] : null;
      if (!Array.isArray(params) || params.length !== 2 || params[1] !== "latest" || !call ||
          !validAddress(call.to) || typeof call.data !== "string" || !/^0x[0-9a-fA-F]{8,2048}$/.test(call.data))
        return send(res, 400, { error: "Invalid token balance request." });
    } else {
      return send(res, 403, { error: "Only read-only BSC balance methods are allowed." });
    }
    try { return send(res, 200, { result: await bscRpc(method, params) }); }
    catch (e) { return send(res, 502, { error: `BSC RPC unavailable: ${e.message}` }); }
  }
  if (req.method === "GET" && u.pathname === "/api/config") {
    const c = readConfig();
    return send(res, 200, { protocolFeeBps: c.protocolFeeBps, protocolFeePercent: (c.protocolFeeBps / 100).toFixed(2), treasuryConfigured: validAddress(c.treasuryAddress), jimiTokenAddress: validAddress(c.jimiTokenAddress) ? c.jimiTokenAddress : "", chainId: c.chainId, swapsEnabled: swapsEnabled(), adminEnabled: Boolean(process.env.JIMI_ADMIN_PASSWORD && process.env.JIMI_ADMIN_PASSWORD.length >= 12) });
  }
  if (req.method === "POST" && u.pathname === "/api/admin/config") {
    const secret = process.env.JIMI_ADMIN_PASSWORD;
    if (!secret || secret.length < 12) return send(res, 503, { error: "Admin access is disabled. Set a JIMI_ADMIN_PASSWORD with at least 12 characters before starting the server." });
    const body = await readBody(req);
    if (!constantTimeEqual(body.password, secret)) return send(res, 401, { error: "Invalid admin password" });
    const current = readConfig();
    const fee = Number(body.protocolFeeBps);
    if (!Number.isInteger(fee) || fee < 0 || fee > 1000) return send(res, 400, { error: "Fee must be an integer from 0 to 1000 basis points (0%–10%)." });
    if (body.treasuryAddress && !validAddress(body.treasuryAddress)) return send(res, 400, { error: "Treasury address must be a valid EVM address." });
    if (body.jimiTokenAddress && !validAddress(body.jimiTokenAddress)) return send(res, 400, { error: "JIMI token address must be a valid EVM address." });
    const next = { ...current, protocolFeeBps: fee, treasuryAddress: body.treasuryAddress || current.treasuryAddress || "", jimiTokenAddress: body.jimiTokenAddress || current.jimiTokenAddress || "", updatedAt: new Date().toISOString() };
    writeConfig(next);
    return send(res, 200, { ok: true, config: { protocolFeeBps: next.protocolFeeBps, treasuryAddress: next.treasuryAddress, jimiTokenAddress: next.jimiTokenAddress, updatedAt: next.updatedAt }, note: "Saved configuration only; no swap fee is collected by this setting." });
  }
  if (req.method === "GET" && u.pathname === "/api/market") {
    try { return send(res, 200, await getMarket()); }
    catch (e) { return send(res, 502, { error: "دریافت اطلاعات بازار ناموفق بود", detail: e.message }); }
  }
  if (req.method === "GET" && u.pathname === "/api/quote") {
    const tokenIn = u.searchParams.get("tokenIn"), tokenOut = u.searchParams.get("tokenOut");
    const amountIn = u.searchParams.get("amountIn"), sender = u.searchParams.get("sender");
    const slippage = Number(u.searchParams.get("slippageBps") || 50);
    if (!validToken(tokenIn) || !validToken(tokenOut) || tokenIn.toLowerCase() === tokenOut.toLowerCase()) return send(res, 400, { error: "Input and output token addresses are invalid or identical." });
    if (!validAmount(amountIn)) return send(res, 400, { error: "amountIn must be a positive integer in token base units." });
    if (!validAddress(sender)) return send(res, 400, { error: "A valid connected wallet address is required." });
    if (!Number.isInteger(slippage) || slippage < 1 || slippage > 2000) return send(res, 400, { error: "Slippage must be between 1 and 2000 bps." });
    const cfg = readConfig();
    if (cfg.protocolFeeBps > 0 && !validAddress(cfg.treasuryAddress)) return send(res, 409, { error: "Configure a valid treasury wallet in Admin before requesting a fee-bearing quote." });
    const rateKey = sender.toLowerCase(), now = Date.now(), previousQuote = quoteRate.get(rateKey) || 0;
    if (now - previousQuote < 500) return send(res, 429, { error: "Please wait briefly before requesting another route." });
    quoteRate.set(rateKey, now);
    if (quoteRate.size > 1000) for (const [key, time] of quoteRate) if (now - time > 60_000) quoteRate.delete(key);
    try {
      const params = new URLSearchParams({ tokenIn, tokenOut, amountIn, origin: sender, gasInclude: "true" });
      if (cfg.protocolFeeBps > 0) {
        params.set("chargeFeeBy", "currency_out"); params.set("feeReceiver", cfg.treasuryAddress);
        params.set("isInBps", "true"); params.set("feeAmount", String(cfg.protocolFeeBps));
      }
      const r = await fetch(`${KYBER_BASE}/routes?${params}`, { headers: { accept: "application/json", "X-Client-Id": CLIENT_ID }, signal: AbortSignal.timeout(15_000) });
      const data = await r.json();
      if (!r.ok || data.code !== 0 || !data.data?.routeSummary) return send(res, 502, { error: data.message || `Aggregator quote failed (HTTP ${r.status})` });
      const summary = data.data.routeSummary;
      if (String(summary.tokenIn || "").toLowerCase() !== tokenIn.toLowerCase() || String(summary.tokenOut || "").toLowerCase() !== tokenOut.toLowerCase() || String(summary.amountIn || "") !== amountIn) return send(res, 502, { error: "Aggregator returned a quote that does not match the requested token pair and amount." });
      if (cfg.protocolFeeBps > 0) {
        const fee = summary.extraFee;
        if (!fee || Number(fee.feeAmount) !== cfg.protocolFeeBps || fee.chargeFeeBy !== "currency_out" || fee.isInBps !== true || String(fee.feeReceiver || "").toLowerCase() !== cfg.treasuryAddress.toLowerCase()) return send(res, 502, { error: "Aggregator quote did not confirm the configured JIMI protocol fee. No route was accepted." });
      }
      const id = crypto.randomUUID();
      quoteCache.set(id, { at: Date.now(), sender: sender.toLowerCase(), tokenIn: tokenIn.toLowerCase(), tokenOut: tokenOut.toLowerCase(), amountIn, slippage, routeSummary: summary, feeBps: cfg.protocolFeeBps, treasuryAddress: cfg.treasuryAddress });
      for (const [key, value] of quoteCache) if (Date.now() - value.at > 10_000) quoteCache.delete(key);
      while (quoteCache.size > 500) quoteCache.delete(quoteCache.keys().next().value);
      return send(res, 200, { quoteId: id, tokenIn: summary.tokenIn, tokenOut: summary.tokenOut, amountIn: summary.amountIn, amountOut: summary.amountOut, amountInUsd: summary.amountInUsd, amountOutUsd: summary.amountOutUsd, gas: summary.gas, gasUsd: summary.gasUsd, route: summary.route, extraFee: summary.extraFee || null, feeBps: cfg.protocolFeeBps, expiresInSeconds: 10, provider: "KyberSwap Aggregator" });
    } catch (e) { return send(res, 502, { error: "Unable to obtain a live swap quote.", detail: e.message }); }
  }
  if (req.method === "POST" && u.pathname === "/api/build") {
    const body = await readBody(req);
    if (!swapsEnabled()) return send(res, 403, { error: "Swap execution is disabled in server settings. Route previews remain available." });
    const quote = quoteCache.get(body.quoteId);
    if (!quote || Date.now() - quote.at > 10_000) return send(res, 410, { error: "Quote expired. Request a fresh quote." });
    if (!validAddress(body.sender) || !validAddress(body.recipient) || body.sender.toLowerCase() !== quote.sender || body.recipient.toLowerCase() !== quote.sender) return send(res, 400, { error: "Transaction sender and recipient must match the wallet that requested the quote." });
    const cfg = readConfig();
    if (cfg.protocolFeeBps !== quote.feeBps || cfg.treasuryAddress.toLowerCase() !== String(quote.treasuryAddress || "").toLowerCase()) return send(res, 409, { error: "Fee settings changed. Request a new quote." });
    try {
      const payload = { routeSummary: quote.routeSummary, sender: body.sender, recipient: body.recipient, origin: body.sender, deadline: Math.floor(Date.now() / 1000) + 300, slippageTolerance: quote.slippage, enableGasEstimation: true, source: "JIMI DEX" };
      const r = await fetch(`${KYBER_BASE}/route/build`, { method: "POST", headers: { accept: "application/json", "content-type": "application/json", "X-Client-Id": CLIENT_ID }, body: JSON.stringify(payload), signal: AbortSignal.timeout(20_000) });
      const data = await r.json();
      const txData = data.data?.data;
      const txValue = String(data.data?.transactionValue ?? "0");
      if (!r.ok || data.code !== 0 || typeof txData !== "string" || !/^0x(?:[0-9a-fA-F]{2})+$/.test(txData) || !validAddress(data.data.routerAddress) || !/^\d{1,78}$/.test(txValue) || BigInt(txValue) > (2n ** 256n - 1n)) return send(res, 502, { error: data.message || `Aggregator transaction build failed (HTTP ${r.status})` });
      quoteCache.delete(body.quoteId);
      const preparedId = crypto.randomUUID();
      preparedCache.set(preparedId, { at: Date.now(), sender: quote.sender, feeBps: quote.feeBps, treasuryAddress: quote.treasuryAddress, deadline: payload.deadline });
      for (const [key, value] of preparedCache) if (Date.now() - value.at > 5 * 60_000) preparedCache.delete(key);
      while (preparedCache.size > 500) preparedCache.delete(preparedCache.keys().next().value);
      return send(res, 200, { preparedId, to: data.data.routerAddress, data: txData, value: txValue, gas: data.data.gas || quote.routeSummary.gas, amountIn: data.data.amountIn || quote.routeSummary.amountIn, amountOut: data.data.amountOut || quote.routeSummary.amountOut, feeBps: quote.feeBps, feeReceiver: quote.treasuryAddress, deadline: payload.deadline, provider: "KyberSwap Aggregator", warning: "Review the wallet transaction details and token approvals before signing." });
    } catch (e) { return send(res, 502, { error: "Unable to build the swap transaction.", detail: e.message }); }
  }
  if (req.method === "POST" && u.pathname === "/api/validate-prepared") {
    const body = await readBody(req);
    const prepared = preparedCache.get(body.preparedId);
    if (!prepared || Date.now() - prepared.at > 5 * 60_000 || Math.floor(Date.now() / 1000) >= prepared.deadline) return send(res, 410, { error: "Prepared transaction expired. Request a fresh quote." });
    if (prepared.used) return send(res, 409, { error: "Prepared transaction has already been validated once. Request a fresh quote to prevent duplicate submission." });
    if (!validAddress(body.sender) || body.sender.toLowerCase() !== prepared.sender) return send(res, 403, { error: "Prepared transaction belongs to a different wallet." });
    if (!swapsEnabled()) return send(res, 403, { error: "Swap execution is disabled in server settings." });
    const current = readConfig();
    if (current.protocolFeeBps !== prepared.feeBps || String(current.treasuryAddress || "").toLowerCase() !== String(prepared.treasuryAddress || "").toLowerCase()) return send(res, 409, { error: "Fee settings changed after this transaction was prepared. Request a fresh quote." });
    prepared.used = true;
    return send(res, 200, { ok: true, deadline: prepared.deadline });
  }
  if (req.method === "GET" && u.pathname === "/api/security") {
    const address = u.searchParams.get("address");
    if (!validAddress(address)) return send(res, 400, { error: "A valid BSC token contract address is required." });
    const cached = securityCache.get(address.toLowerCase());
    if (cached && Date.now() - cached.at < 60_000) return send(res, 200, cached.value);
    try {
      const code = await bscRpc("eth_getCode", [address, "latest"]);
      if (typeof code !== "string" || code === "0x") {
        const value = { address, chainId: 56, codeExists: false, codeLengthBytes: 0, name: null, symbol: null, decimals: null, totalSupply: null, ownerAddress: null, ownerFunctionAvailable: false, isPaused: null, pauseFunctionAvailable: false, isProxy: null, proxyImplementation: null, buyTax: null, sellTax: null, isHoneypot: null, sourceVerified: null, sellability: "Not simulated", flags: ["No contract bytecode found at this address", "No buy/sell simulation performed"] , checkedAt: new Date().toISOString() };
        securityCache.set(address.toLowerCase(), { at: Date.now(), value });
        for (const [key, item] of securityCache) if (Date.now() - item.at > 60_000) securityCache.delete(key);
        while (securityCache.size > 500) securityCache.delete(securityCache.keys().next().value);
        return send(res, 200, value);
      }
      const call = data => bscRpc("eth_call", [{ to: address, data }, "latest"]).catch(() => null);
      const [nameRaw, symbolRaw, decimalsRaw, supplyRaw, ownerRaw, pausedRaw, implementationRaw] = await Promise.all([
        call("0x06fdde03"), call("0x95d89b41"), call("0x313ce567"), call("0x18160ddd"), call("0x8da5cb5b"), call("0x5c975abb"),
        bscRpc("eth_getStorageAt", [address, EIP1967_IMPLEMENTATION_SLOT, "latest"]).catch(() => null)
      ]);
      const decimalsValue = decodeAbiUint(decimalsRaw);
      const supplyValue = decodeAbiUint(supplyRaw);
      const ownerAddress = typeof ownerRaw === "string" && /^0x[0-9a-fA-F]{64}$/.test(ownerRaw) ? "0x" + ownerRaw.slice(-40) : null;
      const pausedValue = decodeAbiUint(pausedRaw);
      const proxyImplementation = typeof implementationRaw === "string" && /^0x[0-9a-fA-F]{64}$/.test(implementationRaw) ? "0x" + implementationRaw.slice(-40) : null;
      const isProxy = proxyImplementation && proxyImplementation.toLowerCase() !== "0x0000000000000000000000000000000000000000";
      const flags = [];
      if (ownerAddress && ownerAddress.toLowerCase() !== "0x0000000000000000000000000000000000000000") flags.push("Owner() returns an active address; privileged controls may remain");
      else if (ownerAddress) flags.push("Owner() returns the zero address; this does not prove the token is safe");
      else flags.push("Owner controls could not be determined");
      if (isProxy) flags.push("EIP-1967 proxy implementation detected; implementation can affect behavior");
      if (pausedValue !== null && pausedValue > 0n) flags.push("paused() reports that the token is paused");
      if (decimalsValue === null || supplyValue === null) flags.push("Some standard ERC-20 metadata calls are unavailable");
      flags.push("Buy/sell taxes were not measured");
      flags.push("Honeypot and sellability simulation was not performed");
      flags.push("Source-code verification and holder concentration were not checked");
      const value = {
        address, chainId: 56, codeExists: true, codeLengthBytes: Math.max(0, (code.length - 2) / 2),
        name: decodeAbiString(nameRaw), symbol: decodeAbiString(symbolRaw), decimals: decimalsValue === null || decimalsValue > 36n ? null : Number(decimalsValue),
        totalSupply: supplyValue === null ? null : supplyValue.toString(), ownerAddress, ownerFunctionAvailable: !!ownerAddress,
        isPaused: pausedValue === null ? null : pausedValue > 0n, pauseFunctionAvailable: pausedValue !== null,
        isProxy: isProxy === null ? null : !!isProxy, proxyImplementation: isProxy ? proxyImplementation : null,
        buyTax: null, sellTax: null, isHoneypot: null, sourceVerified: null, sellability: "Not simulated",
        flags, checkedAt: new Date().toISOString()
      };
      securityCache.set(address.toLowerCase(), { at: Date.now(), value });
      for (const [key, item] of securityCache) if (Date.now() - item.at > 60_000) securityCache.delete(key);
      while (securityCache.size > 500) securityCache.delete(securityCache.keys().next().value);
      return send(res, 200, value);
    } catch (e) { return send(res, 502, { error: "Basic on-chain checks are unavailable.", detail: e.message }); }
  }
  if (req.method === "GET" && u.pathname === "/api/token") {
    const address = u.searchParams.get("address");
    if (!validAddress(address)) return send(res, 400, { error: "آدرس قرارداد BSC معتبر نیست" });
    try { return send(res, 200, await json(`${BASE}/latest/dex/tokens/${address}`)); }
    catch (e) { return send(res, 502, { error: "Token lookup failed", detail: e.message }); }
  }
  if (u.pathname.startsWith("/api/")) return send(res, 404, { error: "API route not found" });
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "Method not allowed" });
  const requested = u.pathname === "/" ? "/index.html" : decodeURIComponent(u.pathname);
  const file = path.resolve(PUBLIC_DIR, "." + path.normalize(requested));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, { error: "Forbidden" });
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }); return res.end("Not found"); }
    const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml" };
    res.writeHead(200, {
      "content-type": types[path.extname(file)] || "application/octet-stream",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store, max-age=0",
      "pragma": "no-cache",
      "x-frame-options": "DENY",
      "referrer-policy": "strict-origin-when-cross-origin",
      "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
    });
    res.end(req.method === "HEAD" ? undefined : buf);
  });
}
const server = http.createServer((req, res) => handle(req, res).catch(e => send(res, 500, { error: "Internal server error", detail: e.message })));
if (require.main === module || process.env.JIMI_LAUNCH_SERVER === "true") {
  server.listen(PORT, HOST, () => {
    console.log(`JIMI DEX running at http://${HOST}:${PORT}`);
  });
}
module.exports = { validAddress, validToken, validAmount, readConfig, shapePair, shapeGeckoNewPools, constantTimeEqual, validRewardUrl, rewardSummary, handle };
