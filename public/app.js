"use strict";
const $ = s => document.querySelector(s);
let lang = "en", tab = "swap", market = null, config = null, walletAccount = null, currentQuote = null, preparedTx = null;
let swapInputBalance = null, swapQuoteTimer = null, swapQuoteCountdown = 10, swapQuoteBusy = false, swapAutoEnabled = false;
const storedSet = key => { try { const value = JSON.parse(localStorage.getItem(key) || "[]"); return new Set(Array.isArray(value) ? value : []); } catch { return new Set(); } };
let watch = storedSet("jimiWatch");
let seenAlerts = storedSet("jimiSeenAlerts");
const locale = () => lang === "fa" ? "fa-IR" : "en-US";
const money = n => n == null ? "—" : "$" + Number(n).toLocaleString(locale(), { maximumFractionDigits: 2 });
const price = n => !n ? "—" : Number(n) < 0.001 ? "$" + Number(n).toPrecision(4) : "$" + Number(n).toLocaleString(locale(), { maximumFractionDigits: 5 });
const safe = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const short = s => { s = String(s || ""); return s.length > 15 ? s.slice(0, 7) + "…" + s.slice(-5) : s; };
const isAddress = s => /^0x[a-fA-F0-9]{40}$/.test(String(s || "")) && String(s).toLowerCase() !== "0x0000000000000000000000000000000000000000";
function status(s) { $("#status").textContent = s; }
function showToast(message, kind = "info") {
  let host = $("#toastHost");
  if (!host) { host = document.createElement("div"); host.id = "toastHost"; host.setAttribute("aria-live", "polite"); document.body.appendChild(host); }
  const item = document.createElement("div"); item.className = `jimi-toast ${kind}`; item.textContent = message; host.appendChild(item);
  setTimeout(() => item.remove(), 6500);
}
function activeRows() {
  if (!market) return [];
  if (tab === "gainers") return market.gainers || [];
  if (tab === "losers") return market.losers || [];
  if (tab === "alerts") return [...new Map((market.alerts || []).map(a => [a.token.address?.toLowerCase(), a.token])).values()];
  if (tab === "watch") return [...watch].map(a => (market.tokens || []).find(x => x.address?.toLowerCase() === a) || [...(market.newTokens || [])].find(x => x.address?.toLowerCase() === a)).filter(Boolean);
  if (tab === "new") return market.newTokens || [];
  return market.newTokens || [];
}
function render() {
  if (!$("#rows")) return;
  const q = $("#search").value.toLowerCase(), min = Number($("#liq").value);
  const sourceRows = tab === "overview" ? [...(market?.gainers || []).slice(0, 8), ...(market?.newTokens || []).slice(0, 12)].filter((x, i, a) => a.findIndex(y => y.address?.toLowerCase() === x.address?.toLowerCase()) === i) : activeRows();
  const rows = sourceRows.filter(x => (`${x.name} ${x.symbol} ${x.address}`).toLowerCase().includes(q)).filter(x => Number(x.liquidityUsd || 0) >= min);
  $("#rows").innerHTML = rows.map(x => {
    const change = x.change24h, cls = change > 0 ? "positive" : change < 0 ? "negative" : "muted";
    const changeText = change == null ? "—" : `${change > 0 ? "+" : ""}${change.toFixed(2)}%`;
    const flags = (x.riskFlags || []).length ? x.riskFlags.join(" · ") : "No basic liquidity flags; contract not verified";
    const addr = (x.address || "").toLowerCase();
    return `<tr><td><div class="token">${x.image ? `<img src="${safe(x.image)}">` : "<div class='coin'>◈</div>"}<div><b>${safe(x.name || "Unknown token")} <small class="symbol">${safe(x.symbol || "")}</small></b><small>${short(x.address)} · BSC</small></div></div></td><td>${price(x.priceUsd)}</td><td class="${cls}">${changeText}</td><td>${money(x.liquidityUsd)}</td><td>${money(x.volume24h)}</td><td><span class="risk ${x.riskFlags?.length ? "warn" : "ok"}">${safe(x.riskLabel || "Unverified")}</span><small class="riskdetail">${safe(flags)}</small></td><td><div class="row-actions"><button class="watch ${watch.has(addr) ? "selected" : ""}" data-watch="${safe(x.address || "")}">${watch.has(addr) ? "★" : "☆"}</button> <button class="trade" data-inspect="${safe(x.address || "")}">Inspect</button> <button class="security-button" data-security="${safe(x.address || "")}">Contract check</button> <button class="trade" data-buy="${safe(x.address || "")}">Buy</button> <button class="watch" data-sell="${safe(x.address || "")}">Sell</button></td></tr>`;
  }).join("");
  if (!rows.length) $("#rows").innerHTML = '<tr><td colspan="7" class="empty">No matching market data. Try another filter or refresh.</td></tr>';
  document.querySelectorAll(".token img").forEach(img => img.addEventListener("error", () => { img.style.display = "none"; }, { once: true }));
  document.querySelectorAll("[data-watch]").forEach(b => b.onclick = () => { const a = b.dataset.watch.toLowerCase(); watch.has(a) ? watch.delete(a) : watch.add(a); localStorage.setItem("jimiWatch", JSON.stringify([...watch])); render(); });
  document.querySelectorAll("[data-inspect]").forEach(b => b.onclick = () => inspect(b.dataset.inspect));
  document.querySelectorAll("[data-security]").forEach(b => b.onclick = () => securityCheck(b.dataset.security));
  document.querySelectorAll("[data-buy]").forEach(b => b.onclick = () => openTokenSwap(b.dataset.buy, "buy"));
  document.querySelectorAll("[data-sell]").forEach(b => b.onclick = () => openTokenSwap(b.dataset.sell, "sell"));
}
function openTokenSwap(address, side) {
  const token=(market?.tokens||[]).concat(market?.newTokens||[],market?.gainers||[],market?.losers||[]).find(x=>x.address?.toLowerCase()===address.toLowerCase())||{address,symbol:"TOKEN",name:"Selected token"};
  const customKey=addCustomSwapToken(token);if(!customKey)return;
  currentQuote=null;preparedTx=null;$("#buildRoute").disabled=true;$("#executeSwap").disabled=true;$("#quoteResult").hidden=true;
  if(side==="buy"){$("#fromAsset").value="BNB";$("#toAsset").value=customKey;}else{$("#fromAsset").value=customKey;$("#toAsset").value="BNB";}
  syncSwapAssets();$("#swapStatus").textContent=side==="buy"?"توکن برای خرید انتخاب شد؛ مقدار BNB را وارد کنید و نرخ زنده بگیرید.":"توکن برای فروش انتخاب شد؛ مقدار توکن را وارد کنید و نرخ زنده بگیرید.";
  setTab("swap");
}
async function securityCheck(address) {
  try {
    const r = await fetch("/api/security?address=" + encodeURIComponent(address)), d = await r.json();
    if (!r.ok) throw Error(d.detail || d.error || "Contract check failed");
    const supply = d.totalSupply && d.decimals != null ? formatUnits(BigInt(d.totalSupply), d.decimals, 4) : "Unknown";
    const yesNo = x => x == null ? "Not checked / unavailable" : x ? "Yes" : "No";
    alert(`Basic on-chain contract checks · BSC
Contract: ${address}
Bytecode found: ${yesNo(d.codeExists)}
Bytecode size: ${d.codeLengthBytes || 0} bytes
Token: ${d.name || "Unknown"} (${d.symbol || "Unknown"})
Decimals: ${d.decimals == null ? "Unknown" : d.decimals}
Total supply: ${supply}
Owner address: ${d.ownerAddress || "Not exposed by contract"}
Proxy detected (EIP-1967): ${yesNo(d.isProxy)}
Paused flag: ${yesNo(d.isPaused)}
Buy/sell taxes: Not measured
Honeypot / sellability: Not simulated
Source verification: Not checked

Findings:
${(d.flags || []).join("\n") || "No additional findings"}

This is a limited read-only check, not a security audit. It cannot confirm that a token is safe or sellable.`);
  } catch (e) { alert("On-chain contract check unavailable: " + e.message); }
}
async function inspect(address) {
  try {
    const r = await fetch("/api/token?address=" + encodeURIComponent(address)), d = await r.json();
    const p = (d.pairs || []).filter(x => x.chainId === "bsc").sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
    if (!p) throw Error("No BSC pair data");
    const tx = p.txns?.h24 || {};
    alert(`${p.baseToken?.name} (${p.baseToken?.symbol})\nPrice: ${price(p.priceUsd)}\n24h: ${p.priceChange?.h24 ?? "—"}%\nLiquidity: ${money(p.liquidity?.usd)}\n24h volume: ${money(p.volume?.h24)}\n24h buys/sells: ${tx.buys ?? 0}/${tx.sells ?? 0}\nDEX: ${p.dexId}\n\nScreening only — contract security and sellability are NOT verified.`);
  } catch (e) { alert("Token details unavailable: " + e.message); }
}
function alertId(a) { return `${a.type}:${a.token.address}:${Math.round((a.token.change24h || 0) * 10) / 10}`; }
function updateAlerts() {
  const alerts = market?.alerts || [], fresh = alerts.filter(a => !seenAlerts.has(alertId(a)));
  $("#alertCount").textContent = alerts.length;
  $("#alertSummary").textContent = alerts.length ? `${alerts.length} signals · ${fresh.length} new since last visit` : "No movement alerts at current thresholds";
  $("#alertbar").classList.toggle("has-alert", fresh.length > 0);
  if (fresh.length && "Notification" in window && Notification.permission === "granted") fresh.slice(0, 3).forEach(a => new Notification("JIMI DEX · " + a.title, { body: `${a.token.name} · ${money(a.token.liquidityUsd)} liquidity` }));
  alerts.forEach(a => seenAlerts.add(alertId(a)));
  localStorage.setItem("jimiSeenAlerts", JSON.stringify([...seenAlerts].slice(-300)));
}
async function load() {
  status("Loading BSC market data and pair metrics…"); $("#rows").innerHTML = "";
  try {
    const r = await fetch("/api/market"), d = await r.json();
    if (!r.ok) throw Error(d.detail || d.error || r.status);
    market = d; $("#pairCount").textContent = d.totalTokens; $("#updated").textContent = "Updated: " + new Date(d.updatedAt).toLocaleTimeString();
    updateAlerts(); render(); status(`${d.totalTokens} BSC tokens with market metrics · ${d.newTokenSource || "market providers"}${d.newTokenWarning ? " · new-pool feed unavailable, fallback shown" : d.providerWarning ? ` · partial provider data: ${d.providerWarning.slice(0, 100)}` : ""}`);
  } catch (e) { status("Market feed unavailable: " + e.message + ". Retry when internet/API is available."); }
}
function newFeedDescription(fa = false) {
  const gecko = String(market?.newTokenSource || "").startsWith("GeckoTerminal");
  if (fa) return gecko ? "استخرهای نقدینگی تازه؛ ایجاد استخر لزوماً به معنی ایجاد قرارداد توکن جدید نیست." : "فهرست پروفایل‌های منتخب DexScreener؛ فهرست کامل توکن‌های تازه‌ساخته‌شده نیست.";
  return gecko ? "Recently created liquidity pools; a new pool does not always mean a newly deployed token." : "Latest enhanced DexScreener profiles only; not a complete list of newly deployed tokens.";
}
function setTab(t) {
  tab = t; document.querySelectorAll(".nav").forEach(b => b.classList.toggle("active", b.dataset.tab === t));
  requestAnimationFrame(()=>{ const el = t==="swap" ? $("#swapView") : $("#marketView"); if(el) el.scrollIntoView({behavior:"smooth", block:"start"}); });
  const marketView = ["overview", "new", "gainers", "losers", "alerts", "watch"].includes(t);
  $("#marketView").hidden = !marketView; $("#walletView").hidden = t !== "wallet"; $("#swapView").hidden = !["swap", "overview"].includes(t); if (t === "overview") $("#swapView").classList.add("home-swap"); else $("#swapView").classList.remove("home-swap"); $("#rewardsView").hidden = t !== "rewards"; if (t === "rewards") loadRewards();
  const names = { overview:"Market overview", new:"New pools & token listings", gainers:"Top 24h gainers · tracked set", losers:"Top 24h losers · tracked set", alerts:"Market alerts", watch:"Your watchlist" };
  if (marketView) { $("#listTitle").textContent = names[t]; $("#listDesc").textContent = t === "gainers" || t === "losers" ? "Ranked within the tracked GeckoTerminal top-pool and DexScreener sample; not the entire BSC market or a forecast" : t === "alerts" ? "Signals for large moves and recently boosted tokens" : t === "new" ? `${market?.newTokenSource || "New-pool feed"} · ${newFeedDescription(false)}` : "Market discovery from a limited provider sample"; render(); }
  if (lang === "fa") applyLanguage();
}
const discoveredWallets = new Map();
const discoveredWalletInfo = new Map();
let walletDiscoveryReady = false;
function collectInjectedProviders() {
  const list = [];
  const add = p => { if (p && typeof p.request === "function" && !list.includes(p)) list.push(p); };
  const eth = window.ethereum;
  if (Array.isArray(eth?.providers)) eth.providers.forEach(add);
  add(eth);
  add(window.tokenpocket?.ethereum); add(window.trustwallet?.ethereum);
  add(window.BinanceChain); add(window.okxwallet); add(window.coinbaseWalletExtension);
  for (const p of discoveredWallets.values()) add(p);
  return list;
}
function discoverWalletProviders() {
  if (walletDiscoveryReady) return;
  walletDiscoveryReady = true;
  window.addEventListener("eip6963:announceProvider", event => {
    const info = event.detail?.info, provider = event.detail?.provider;
    if (info?.uuid && provider?.request) { discoveredWallets.set(info.uuid, provider); discoveredWalletInfo.set(info.uuid, info); }
  });
  try { window.dispatchEvent(new Event("eip6963:requestProvider")); } catch {}
}
function walletProvider() {
  discoverWalletProviders();
  const candidates = collectInjectedProviders();
  return candidates.find(p => p.isTokenPocket) || candidates.find(p => p.isMetaMask) || candidates.find(p => p.isTrust) || candidates.find(p => p.isBinance) || candidates[0] || null;
}
let activeWalletProvider = null;
async function rpc(method, params = []) {
  activeWalletProvider = activeWalletProvider || walletProvider();
  if (!activeWalletProvider) throw Error("کیف پول EVM پیدا نشد. افزونه کیف پول را فعال کنید یا از مرورگر داخلی کیف پول استفاده کنید.");
  try {
    return await activeWalletProvider.request({ method, params });
  } catch (walletError) {
    // Read-only balance calls can use the server-side BSC RPC if the in-app
    // wallet provider's RPC is unavailable or blocked. Signing stays in-wallet.
    if (method !== "eth_getBalance" && method !== "eth_call") throw walletError;
    const response = await fetch("/api/wallet/rpc", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ method, params })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) throw Error(data.error || `BSC RPC fallback HTTP ${response.status}`);
    return data.result;
  }
}
function setWalletUi(connected) {
  const button = $("#connectWallet");
  if (button) button.textContent = connected ? short(walletAccount) : (lang === "fa" ? "اتصال کیف پول" : "Connect wallet");
  if($("#connectSwapWallet")){ $("#connectSwapWallet").hidden=!!connected; }
  if($("#walletConnect2")){ $("#walletConnect2").textContent=connected?(lang==="fa"?"کیف پول متصل است":"Wallet connected"):(lang==="fa"?"اتصال کیف پول":"Connect wallet"); }
  if (!connected) {
    $("#walletAddress").textContent = "Not connected";
    $("#walletNetwork").textContent = "Connect TokenPocket or MetaMask";
    $("#fromBalance").textContent = "موجودی: اتصال کیف پول";
    $("#toBalance").textContent = "برآورد دریافتی";
  }
}
const walletEventProviders = new WeakSet();
function attachWalletEvents(provider) {
  if (!provider?.on || walletEventProviders.has(provider)) return;
  walletEventProviders.add(provider);
  provider.on("accountsChanged", accounts => {
    walletAccount = accounts?.[0] || null; currentQuote = null; preparedTx = null;
    $("#buildRoute").disabled = true; $("#executeSwap").disabled = true;
    if (walletAccount) { setWalletUi(true); refreshWallet(); if (tab === "rewards") loadRewards(); }
    else { walletAccount = null; $("#disconnectWallet").click(); }
  });
  provider.on("chainChanged", () => {
    currentQuote = null; preparedTx = null; $("#buildRoute").disabled = true; $("#executeSwap").disabled = true;
    refreshWallet();
    $("#swapStatus").textContent = "شبکه کیف پول تغییر کرد؛ برای ادامه، BNB Smart Chain را انتخاب کنید و نرخ تازه بگیرید.";
  });
  provider.on("disconnect", () => { walletAccount = null; currentQuote = null; preparedTx = null; setWalletUi(false); });
}
function hexToBigInt(value) { try { return BigInt(value || "0x0"); } catch { return 0n; } }
function formatUnits(value, decimals, places = 5) { const base = 10n ** BigInt(decimals), whole = value / base, fraction = (value % base).toString().padStart(decimals, "0").slice(0, places).replace(/0+$/, ""); return whole.toLocaleString("en-US") + (fraction ? "." + fraction : ""); }
async function refreshWallet() {
  if (!walletAccount) return;
  try {
    const chain = await rpc("eth_chainId"), onBsc = parseInt(chain, 16) === 56;
    $("#walletNetwork").textContent = onBsc ? "Connected · BNB Smart Chain" : `Wrong network · chain ${Number(chain)} (switch to 56)`;
    $("#walletAddress").textContent = short(walletAccount);
    $("#connectWallet").textContent = short(walletAccount);
    if (!onBsc) { $("#bnbBalance").textContent = "Switch network"; $("#jimiBalance").textContent = "—"; $("#assetRows").innerHTML = '<tr><td colspan="3" class="empty">Switch to BNB Smart Chain to load token balances.</td></tr>'; $("#fromBalance").textContent = "شبکه را روی BNB Chain بگذارید"; $("#toBalance").textContent = "شبکه نادرست"; return; }
    const bal = hexToBigInt(await rpc("eth_getBalance", [walletAccount, "latest"]));
    const bnb = formatUnits(bal, 18, 6);
    $("#bnbBalance").textContent = bnb + " BNB";
    const assets = [
      { symbol: "USDT", address: "0x55d398326f99059fF775485246999027B3197955" },
      { symbol: "USDC", address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d" },
      { symbol: "CAKE", address: "0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82" }
    ];
    if (config?.jimiTokenAddress && isAddress(config.jimiTokenAddress) && !assets.some(x => x.address.toLowerCase() === config.jimiTokenAddress.toLowerCase())) assets.push({ symbol: "JIMI", address: config.jimiTokenAddress });
    const selector = "0x70a08231" + walletAccount.slice(2).toLowerCase().padStart(64, "0");
    const balances = await Promise.all(assets.map(async asset => {
      try {
        const [rawBalance, rawDecimals] = await Promise.all([
          rpc("eth_call", [{ to: asset.address, data: selector }, "latest"]),
          rpc("eth_call", [{ to: asset.address, data: "0x313ce567" }, "latest"])
        ]);
        const decimals = Number(hexToBigInt(rawDecimals));
        if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw Error("Invalid decimals");
        return { ...asset, balance: formatUnits(hexToBigInt(rawBalance), decimals, 6) };
      } catch { return { ...asset, balance: "Unavailable" }; }
    }));
    $("#assetRows").innerHTML = `<tr><td><b>BNB</b></td><td>${safe(bnb)}</td><td>Native asset</td></tr>` + balances.map(x => `<tr><td><b>${safe(x.symbol)}</b></td><td>${safe(x.balance)}</td><td>${short(x.address)}</td></tr>`).join("");
    if (config?.jimiTokenAddress && isAddress(config.jimiTokenAddress)) {
      const jimi = balances.find(x => x.symbol === "JIMI");
      $("#jimiBalance").textContent = (jimi?.balance || "Unavailable") + " JIMI";
      $("#jimiBalanceNote").textContent = "Balance read from configured JIMI contract";
    } else { $("#jimiBalance").textContent = "Not deployed"; $("#jimiBalanceNote").textContent = "JIMI token contract not configured"; }
    await refreshSwapBalances(bnb, balances);
  } catch (e) { $("#walletNetwork").textContent = e.message; }
}
async function connectWallet() {
  try {
    activeWalletProvider = walletProvider();
    discoverWalletProviders();
    await new Promise(resolve => setTimeout(resolve, 180));
    const candidates = collectInjectedProviders();
    if (!candidates.length) throw Error("هیچ کیف پول سازگار EVM شناسایی نشد. افزونه کیف پول را نصب/فعال کنید یا سایت را در DApp Browser کیف پول باز کنید.");
    if (candidates.length === 1) activeWalletProvider = candidates[0];
    else {
      const labels = candidates.map((p, i) => {
        const info = [...discoveredWallets.entries()].find(([, provider]) => provider === p);
        const name = info ? discoveredWalletInfo.get(info[0])?.name : null;
        return `${i + 1}. ${name || (p.isTokenPocket ? "TokenPocket" : p.isMetaMask ? "MetaMask" : p.isTrust ? "Trust Wallet" : p.isBinance ? "Binance Wallet" : "EVM Wallet")}`;
      }).join("\n");
      const choice = window.prompt(`Choose wallet provider:\n${labels}\n\nEnter number`, "1");
      const index = Number(choice) - 1;
      if (choice === null) return;
      if (!Number.isInteger(index) || index < 0 || index >= candidates.length) throw Error("انتخاب کیف پول معتبر نیست.");
      activeWalletProvider = candidates[index];
    }
    attachWalletEvents(activeWalletProvider);
    const accounts = await rpc("eth_requestAccounts"); if (!accounts?.length) throw Error("Wallet did not return an account.");
    walletAccount = accounts[0]; setWalletUi(true);
    const chain = await rpc("eth_chainId");
    if (parseInt(chain, 16) !== 56) {
      try { await rpc("wallet_switchEthereumChain", [{ chainId: "0x38" }]); }
      catch (switchError) {
        if (switchError.code === 4902) await rpc("wallet_addEthereumChain", [{ chainId:"0x38", chainName:"BNB Smart Chain", nativeCurrency:{name:"BNB",symbol:"BNB",decimals:18}, rpcUrls:["https://bsc-dataseed.binance.org/"], blockExplorerUrls:["https://bscscan.com/"] }]);
        else throw switchError;
      }
    }
    await refreshWallet(); setTab("swap");
    $("#swapStatus").textContent = "کیف پول متصل شد؛ دارایی، مقدار و نرخ زنده را بررسی کنید.";
    showToast("کیف پول با موفقیت متصل شد", "success");
  } catch (e) { showToast("اتصال کیف پول ناموفق بود: " + e.message, "error"); }
}
async function loadConfig() {
  try { const r = await fetch("/api/config"), d = await r.json(); if (!r.ok) throw Error(d.error); config = d; $("#feeValue").textContent = d.protocolFeePercent + "%"; $("#adminFee").value = d.protocolFeePercent; $("#executeSwap").disabled = true; $("#executeSwap").title = d.swapsEnabled ? "Prepare a transaction before execution" : "Execution disabled by server setting"; $("#swapIntro").textContent = d.swapsEnabled ? "LIVE SWAP EXECUTION IS ENABLED. Only continue if you have completed testnet checks and understand that real funds and gas are at risk." : "JIMI DEX routes through existing BSC DEX liquidity pools; it does not need to seed its own pools. Get a live route preview from the aggregator. Transaction execution is disabled by default until testnet and security checks are complete."; $("#swapFeeNote").textContent = `The ${d.protocolFeePercent}% fee is charged in the output token when a treasury wallet is configured and the aggregator confirms it.`; $("#treasuryAddress").placeholder = d.treasuryConfigured ? "Already configured — leave blank to keep" : "0x…"; $("#jimiAddress").placeholder = d.jimiTokenAddress ? "JIMI token configured — enter new address to replace" : "0x…"; if (lang === "fa") applyLanguage(); if (walletAccount) await refreshWallet(); }
  catch (e) { console.warn("Config unavailable", e); }
}
async function tokenDecimals(address) {
  if (address.toLowerCase() === "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee") return 18;
  const raw = await rpc("eth_call", [{ to: address, data: "0x313ce567" }, "latest"]);
  const value = Number(hexToBigInt(raw));
  if (!Number.isInteger(value) || value < 0 || value > 36) throw Error("Unsupported token decimals");
  return value;
}
function toBaseUnits(value, decimals) {
  const text = String(value).trim();
  if (!/^\d+(\.\d+)?$/.test(text)) throw Error("Enter a normal decimal amount (no exponent notation).");
  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > decimals) throw Error(`This token supports at most ${decimals} decimal places.`);
  return (BigInt(whole || "0") * (10n ** BigInt(decimals)) + BigInt((fraction + "0".repeat(decimals)).slice(0, decimals) || "0")).toString();
}
async function getQuote() {
  if (!walletAccount) throw Error("Connect your wallet first.");
  if (Number(await rpc("eth_chainId")) !== 56) throw Error("Switch your wallet to BNB Smart Chain first.");
  if (!syncSwapAssets()) { const reason = $("#swapStatus")?.textContent?.trim(); throw Error(reason || "انتخاب دارایی‌ها معتبر نیست؛ دارایی پرداختی و دریافتی را دوباره بررسی کنید."); }
  const tokenIn = $("#tokenIn").value.trim(), tokenOut = $("#tokenOut").value.trim();
  if (!isAddress(tokenIn) && tokenIn.toLowerCase() !== "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee") throw Error("Invalid input token address.");
  if (!isAddress(tokenOut) && tokenOut.toLowerCase() !== "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee") throw Error("Invalid output token address.");
  if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) throw Error("دارایی پرداختی و دریافتی یکسان هستند؛ یکی را تغییر دهید.");
  const decimals = await tokenDecimals(tokenIn), amountIn = toBaseUnits($("#amountIn").value, decimals);
  $("#swapStatus").textContent = "Fetching routes and fee-inclusive quote…";
  $("#quoteResult").hidden = true; $("#buildRoute").disabled = true; $("#executeSwap").disabled = true; currentQuote = null; preparedTx = null;
  const params = new URLSearchParams({ tokenIn, tokenOut, amountIn, sender: walletAccount, slippageBps: $("#slippage").value });
  const r = await fetch("/api/quote?" + params), d = await r.json();
  if (!r.ok) throw Error(d.detail || d.error || "Quote failed");
  currentQuote = { ...d, slippage: Number($("#slippage").value), inputDecimals: decimals, inputAmountHuman: $("#amountIn").value, outputDecimals: await tokenDecimals(tokenOut) };
  const routeNames = (d.route || []).flat().map(x => x.exchange || x.poolType || "DEX");
  const uniqueRoutes = [...new Set(routeNames)];
  $("#quoteResult").innerHTML = `<div class="quote-grid"><div><small>Estimated output</small><b>${formatUnits(BigInt(d.amountOut), currentQuote.outputDecimals, 6)} tokens</b></div><div><small>Estimated gas</small><b>${safe(d.gas || "—")}</b></div><div><small>JIMI protocol fee</small><b>${(Number(d.feeBps) / 100).toFixed(2)}%</b></div><div><small>Input value</small><b>${money(d.amountInUsd)}</b></div><div><small>Output value</small><b>${money(d.amountOutUsd)}</b></div><div><small>Gas estimate</small><b>${d.gasUsd == null ? "—" : money(d.gasUsd)}</b></div></div><div class="route-chips">${uniqueRoutes.map(x => `<span>${safe(x)}</span>`).join("") || "<span>Aggregator route</span>"}</div><p>Quote expires in about ${d.expiresInSeconds} seconds. ${config?.swapsEnabled ? "Prepare promptly if you intend to execute." : "This is preview-only while transaction building is disabled."} Output is an estimate, not guaranteed. The fee is taken in the output token when the aggregator supports the configured fee.</p>`;
  $("#amountOut").textContent = formatUnits(BigInt(d.amountOut), currentQuote.outputDecimals, 6);
  const outHuman = Number(formatUnits(BigInt(d.amountOut), currentQuote.outputDecimals, 6));
  const inHuman = Number($("#amountIn").value);
  $("#swapRateInfo").innerHTML = inHuman > 0 ? `نرخ زنده: 1 ${safe($("#fromAsset").value)} ≈ ${(outHuman/inHuman).toLocaleString(undefined,{maximumFractionDigits:8})} ${safe($("#toAsset").value)} <span class="rate-countdown" id="rateCountdown">به‌روزرسانی خودکار تا ۱۰ ثانیه</span>` : "نرخ زنده دریافت شد";
  startSwapQuoteRefresh();
  $("#swapFeeBadge").textContent = `${(Number(d.feeBps) / 100).toFixed(2)}٪ کارمزد پروتکل · گس: ${safe(d.gas || "—")}`;
  $("#quoteResult").hidden = false; $("#buildRoute").disabled = false; $("#swapStatus").textContent = "مسیر زنده دریافت شد؛ مقدار و هزینه‌ها را پیش از ادامه بررسی کنید.";
}
async function buildRoute() {
  if (!currentQuote || !walletAccount) throw Error("Get a fresh quote first.");
  $("#swapStatus").textContent = "Building transaction data…";
  const r = await fetch("/api/build", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({ quoteId:currentQuote.quoteId, sender:walletAccount, recipient:walletAccount }) });
  const d = await r.json(); if (!r.ok) throw Error(d.error || "Transaction build failed");
  preparedTx = d;
  $("#buildRoute").disabled = true;
  $("#executeSwap").disabled = !config?.swapsEnabled;
  $("#quoteResult").insertAdjacentHTML("beforeend", `<div class="prepared-note"><b>Transaction data prepared — not sent.</b><p>Router: ${safe(d.to)}<br>Native value: ${safe(d.value)} wei<br>Deadline: ${safe(new Date(Number(d.deadline) * 1000).toLocaleTimeString())}<br>Gas estimate: ${safe(d.gas || "—")}<br>Fee receiver: ${safe(d.feeReceiver || "not configured")}</p><p>${safe(d.warning)}</p></div>`);
  $("#swapStatus").textContent = config?.swapsEnabled ? "Transaction prepared. Review the wallet prompt carefully, then use Execute swap." : "Prepared successfully. Execution is disabled by the local server setting.";
}
async function waitForReceipt(hash) {
  for (let i = 0; i < 180; i++) {
    const receipt = await rpc("eth_getTransactionReceipt", [hash]);
    if (receipt) return receipt;
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw Error("Transaction is still pending. Check BscScan using the transaction hash in your wallet.");
}
function encodeApprove(spender, amount) {
  return "0x095ea7b3" + spender.slice(2).toLowerCase().padStart(64, "0") + BigInt(amount).toString(16).padStart(64, "0");
}
function encodeAllowance(owner, spender) {
  return "0xdd62ed3e" + owner.slice(2).toLowerCase().padStart(64, "0") + spender.slice(2).toLowerCase().padStart(64, "0");
}
async function executeSwap() {
  if (!config?.swapsEnabled) throw Error("Swap execution is disabled by the local server. Complete testnet and security checks before enabling it.");
  if (!walletAccount || !currentQuote || !preparedTx) throw Error("Connect your wallet, get a fresh quote and prepare the transaction first.");
  if (preparedTx.deadline && Math.floor(Date.now() / 1000) >= Number(preparedTx.deadline) - 15) { currentQuote = null; preparedTx = null; $("#buildRoute").disabled = true; $("#executeSwap").disabled = true; throw Error("Prepared transaction is about to expire. Request a fresh quote and prepare again."); }
  if (Number(await rpc("eth_chainId")) !== 56) throw Error("Switch your wallet to BNB Smart Chain first.");
  const expectedOut = formatUnits(BigInt(currentQuote.amountOut), currentQuote.outputDecimals, 6);
  const confirmed = window.confirm(`You are about to submit a real BNB Chain swap.\n\nInput: ${currentQuote.inputAmountHuman} (${currentQuote.tokenIn})\nEstimated output: ${expectedOut} (${currentQuote.tokenOut})\nJIMI fee: ${(Number(currentQuote.feeBps) / 100).toFixed(2)}%\nSlippage: ${(currentQuote.slippage || Number($("#slippage").value)) / 100}%\n\nThis can spend real funds and network gas. Continue?`);
  if (!confirmed) return;
  $("#executeSwap").disabled = true;
  const native = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
  try {
    if (currentQuote.tokenIn.toLowerCase() !== native) {
      const allowanceRaw = await rpc("eth_call", [{ to: currentQuote.tokenIn, data: encodeAllowance(walletAccount, preparedTx.to) }, "latest"]);
      let allowance = hexToBigInt(allowanceRaw);
      const needed = BigInt(currentQuote.amountIn);
      if (allowance < needed) {
        if (allowance > 0n) {
          $("#swapStatus").textContent = "Resetting previous token allowance…";
          const resetHash = await rpc("eth_sendTransaction", [{ from: walletAccount, to: currentQuote.tokenIn, data: encodeApprove(preparedTx.to, 0), value: "0x0" }]);
          const resetReceipt = await waitForReceipt(resetHash);
          if (String(resetReceipt.status).toLowerCase() !== "0x1") throw Error("Allowance reset transaction failed.");
        }
        $("#swapStatus").textContent = "Approve exact token amount in your wallet…";
        const approvalHash = await rpc("eth_sendTransaction", [{ from: walletAccount, to: currentQuote.tokenIn, data: encodeApprove(preparedTx.to, needed), value: "0x0" }]);
        const approvalReceipt = await waitForReceipt(approvalHash);
        if (String(approvalReceipt.status).toLowerCase() !== "0x1") throw Error("Token approval transaction failed.");
      }
    }
    if (preparedTx.deadline && Math.floor(Date.now() / 1000) >= Number(preparedTx.deadline) - 15) throw Error("The prepared route expired while waiting for token approval. Get a fresh quote and prepare again.");
    const validationResponse = await fetch("/api/validate-prepared", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({ preparedId:preparedTx.preparedId, sender:walletAccount }) });
    const validation = await validationResponse.json();
    if (!validationResponse.ok) { currentQuote = null; preparedTx = null; $("#buildRoute").disabled = true; throw Error(validation.error || "Prepared transaction is no longer valid."); }
    preparedTx.validated = true;
    $("#swapStatus").textContent = "Simulating swap gas with your wallet…";
    const value = "0x" + BigInt(preparedTx.value || "0").toString(16);
    const tx = { from: walletAccount, to: preparedTx.to, data: preparedTx.data, value };
    const estimatedGas = BigInt(await rpc("eth_estimateGas", [tx]));
    if (estimatedGas <= 0n) throw Error("Wallet returned an invalid gas estimate.");
    tx.gas = "0x" + (estimatedGas * 120n / 100n).toString(16);
    $("#swapStatus").textContent = "Confirm the swap transaction in your wallet…";
    const hash = await rpc("eth_sendTransaction", [tx]);
    currentQuote = null; preparedTx = null; $("#buildRoute").disabled = true; $("#executeSwap").disabled = true;
    $("#quoteResult").insertAdjacentHTML("beforeend", `<div class="prepared-note"><b>Swap transaction submitted — awaiting confirmation.</b><p>Transaction: <a href="https://bscscan.com/tx/${safe(hash)}" target="_blank" rel="noopener noreferrer">${safe(hash)}</a></p></div>`);
    $("#swapStatus").textContent = "تراکنش ارسال شد؛ منتظر تأیید شبکه BNB هستیم…";
    showToast("تراکنش ارسال شد؛ در انتظار تأیید شبکه", "info");
    const receipt = await waitForReceipt(hash);
    if (String(receipt.status).toLowerCase() !== "0x1") throw Error("Swap transaction reverted. Open the transaction on BscScan for details.");
    $("#quoteResult").insertAdjacentHTML("beforeend", `<div class="prepared-note"><b>Swap confirmed on BNB Smart Chain.</b><p>Transaction: <a href="https://bscscan.com/tx/${safe(hash)}" target="_blank" rel="noopener noreferrer">${safe(hash)}</a></p></div>`);
    $("#swapStatus").textContent = "Swap confirmed. Refreshing wallet balances…";
    await refreshWallet();
    $("#swapStatus").textContent = "سواپ با موفقیت تأیید شد و موجودی کیف پول به‌روزرسانی شد.";
    showToast("سواپ با موفقیت در شبکه تأیید شد", "success");
  } catch (e) {
    if (preparedTx?.validated) { currentQuote = null; preparedTx = null; $("#buildRoute").disabled = true; }
    $("#swapStatus").textContent = e.message;
    showToast("سواپ ناموفق بود: " + e.message, "error");
    throw e;
  } finally {
    $("#executeSwap").disabled = !config?.swapsEnabled || !currentQuote || !preparedTx;
  }
}
async function saveAdmin() {
  const percent = Number($("#adminFee").value), bps = Math.round(percent * 100);
  const payload = { password: $("#adminPassword").value, protocolFeeBps: bps, treasuryAddress: $("#treasuryAddress").value.trim(), jimiTokenAddress: $("#jimiAddress").value.trim() };
  $("#adminStatus").textContent = "Saving…";
  try { const r = await fetch("/api/admin/config", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(payload) }); const d = await r.json(); if (!r.ok) throw Error(d.error || "Save failed"); $("#adminStatus").textContent = d.note; $("#adminPassword").value = ""; await loadConfig(); }
  catch (e) { $("#adminStatus").textContent = e.message; }
}

document.querySelectorAll(".nav").forEach(b => b.onclick = () => setTab(b.dataset.tab));
if ($("#openSwapHero")) $("#openSwapHero").onclick = () => setTab("swap");
$("#refresh").onclick = load; $("#search").oninput = render; $("#liq").onchange = render; $("#viewAlerts").onclick = () => setTab("alerts");
$("#notify").onclick = async () => { if (!("Notification" in window)) { alert("Browser notifications are not supported here."); return; } const p = await Notification.requestPermission(); $("#notify").textContent = p === "granted" ? "Alerts enabled" : "Enable alerts"; if (p === "granted") alert("Browser notifications enabled while this page is open."); };
$("#connectWallet").onclick = connectWallet; $("#walletConnect2").onclick = connectWallet; if($("#connectSwapWallet")) $("#connectSwapWallet").onclick = connectWallet;
$("#disconnectWallet").onclick = () => { currentQuote = null; preparedTx = null; $("#buildRoute").disabled = true; $("#executeSwap").disabled = true; walletAccount = null; setWalletUi(false); $("#assetRows").innerHTML = '<tr><td colspan="3" class="empty">Connect your wallet to load balances.</td></tr>'; $("#walletAddress").textContent = "Not connected"; $("#walletNetwork").textContent = "Wallet view disconnected"; $("#bnbBalance").textContent = "—"; $("#jimiBalance").textContent = "—"; $("#connectWallet").textContent = "Connect wallet"; };
$("#adminButton")?.addEventListener("click", () => { $("#adminPanel").hidden = false; });
$("#closeAdmin").onclick = () => { $("#adminPanel").hidden = true; }; $("#saveAdmin").onclick = saveAdmin;
const DEFAULT_JIMI = "0x330352FCf600b79aBD007a1A4A80245A673d2C3D";
const SWAP_ASSETS = { BNB:{address:"0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE",name:"BNB · بایننس کوین",icon:"◆",iconClass:"bnb-icon"}, USDT:{address:"0x55d398326f99059fF775485246999027B3197955",name:"USDT · تتر",icon:"₮",iconClass:"usdt-icon"}, USDC:{address:"0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",name:"USDC · یو‌اس‌دی کوین",icon:"$",iconClass:"usdt-icon"}, CAKE:{address:"0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82",name:"CAKE · پنکیک سواپ",icon:"🥞",iconClass:"jimi-icon"}, WBNB:{address:"0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c",name:"WBNB · رپد BNB",icon:"◆",iconClass:"bnb-icon"}, JIMI:{address:DEFAULT_JIMI,name:"JIMI · توکن جیمی",icon:"J",iconClass:"jimi-icon",logo:"/jimi-logo.png"} };
function addCustomSwapToken(token){
  if(!token?.address || !isAddress(token.address)) return null;
  const symbol=String(token.symbol||"TOKEN").toUpperCase().replace(/[^A-Z0-9._-]/g,"").slice(0,12)||"TOKEN";
  const key="CUSTOM_"+token.address.toLowerCase();
  SWAP_ASSETS[key]={address:token.address,name:`${token.name||symbol} · ${symbol}`,icon:symbol.slice(0,2),iconClass:"jimi-icon"};
  [$("#fromAsset"),$("#toAsset")].forEach(select=>{if(![...select.options].some(o=>o.value===key)){const opt=document.createElement("option");opt.value=key;opt.textContent=symbol;select.appendChild(opt);}});
  return key;
}
function setSwapIcon(elId,a){const el=$(elId);if(!el)return;el.className="asset-icon "+a.iconClass;el.innerHTML="";if(a.logo){const img=document.createElement("img");img.src=a.logo;img.alt="JIMI";el.appendChild(img);}else{el.textContent=a.icon;}}
function syncSwapAssets(){const from=$("#fromAsset").value,to=$("#toAsset").value;if(from===to){$("#swapStatus").textContent="ارز پرداختی و دریافتی نمی‌توانند یکسان باشند.";return false;}if((from==="JIMI"||to==="JIMI")&&!config?.jimiTokenAddress){$("#swapStatus").textContent="آدرس قرارداد JIMI هنوز در تنظیمات مدیر ثبت نشده است.";return false;}SWAP_ASSETS.JIMI.address=config?.jimiTokenAddress||DEFAULT_JIMI; if(![...$("#fromAsset").options].some(o=>o.value==="JIMI")){} ["USDC","CAKE","WBNB","JIMI"].forEach(k=>{for(const s of [$("#fromAsset"),$("#toAsset")]){if(![...s.options].some(o=>o.value===k)){const o=document.createElement("option");o.value=k;o.textContent=k==="WBNB"?"WBNB":k; s.appendChild(o);}}});const a=SWAP_ASSETS[from],b=SWAP_ASSETS[to];if(!a?.address||!b?.address){$("#swapStatus").textContent="آدرس قرارداد این دارایی معتبر نیست.";return false;}$("#tokenIn").value=a.address;$("#tokenOut").value=b.address;setSwapIcon("#fromIcon",a);setSwapIcon("#toIcon",b);$("#fromName").textContent=a.name;$("#toName").textContent=b.name;$("#amountOut").textContent="—";$("#swapRateInfo").textContent="نرخ تبدیل پس از دریافت قیمت زنده نمایش داده می‌شود.";if(currentQuote){currentQuote=null;preparedTx=null;$("#buildRoute").disabled=true;$("#executeSwap").disabled=true;$("#quoteResult").hidden=true;}if(walletAccount)refreshSwapBalances();return true;}
async function refreshSwapBalances(nativeBalance=null, tokenBalances=null){
  if(!walletAccount || parseInt(await rpc("eth_chainId"),16)!==56){$("#fromBalance").textContent="اتصال کیف پول / شبکه BSC";return;}
  const lookup=async key=>{const a=SWAP_ASSETS[key];if(!a?.address)return "—";if(a.address.toLowerCase()==="0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"){const raw=nativeBalance==null?hexToBigInt(await rpc("eth_getBalance",[walletAccount,"latest"])):null;return (nativeBalance??formatUnits(raw,18,5))+" BNB";}const known=(tokenBalances||[]).find(x=>x.address.toLowerCase()===a.address.toLowerCase());if(known)return known.balance+" "+key.replace(/^CUSTOM_.*/,"TOKEN");const dec=await tokenDecimals(a.address),sel="0x70a08231"+walletAccount.slice(2).toLowerCase().padStart(64,"0"),raw=hexToBigInt(await rpc("eth_call",[{to:a.address,data:sel},"latest"]));return formatUnits(raw,dec,5)+" "+key;};
  try{const fromText=await lookup($("#fromAsset").value);$("#fromBalance").textContent="موجودی: "+fromText;const m=String(fromText).match(/[0-9]+(?:\.[0-9]+)?/);swapInputBalance=m?Number(m[0]):null;updateVolumeFromAmount();}catch{swapInputBalance=null;$("#fromBalance").textContent="موجودی نامشخص";}
  try{$("#toBalance").textContent="موجودی فعلی: "+await lookup($("#toAsset").value);}catch{$("#toBalance").textContent="موجودی نامشخص";}
  $("#connectSwapWallet").hidden=true;
}
function updateVolumeFromAmount(){
  const slider=$("#volumePercent"), label=$("#volumePercentLabel");if(!slider||!label)return;
  const amount=Number($("#amountIn").value||0), pct=swapInputBalance>0?Math.max(0,Math.min(100,Math.round(amount/swapInputBalance*100))):0;
  slider.value=String(pct);label.textContent=pct+"٪";
}
function setAmountFromVolume(value){
  const pct=Math.max(0,Math.min(100,Number(value)||0));$("#volumePercentLabel").textContent=pct+"٪";
  if(!(swapInputBalance>0)){ $("#swapStatus").textContent="برای انتخاب درصد، ابتدا کیف پول را وصل و موجودی را دریافت کنید.";return; }
  let amount=swapInputBalance*pct/100;
  // Keep a small native BNB reserve for network gas when BNB is the input asset.
  if($("#fromAsset").value==="BNB"&&pct===100){amount=Math.max(0,swapInputBalance-0.003);$("#swapStatus").textContent="برای کارمزد شبکه، ۰٫۰۰۳ BNB کنار گذاشته شد.";}
  $("#amountIn").value=amount>0?Number(amount.toPrecision(10)).toString():"0";
  if(currentQuote){currentQuote=null;preparedTx=null;$("#buildRoute").disabled=true;$("#executeSwap").disabled=true;$("#quoteResult").hidden=true;$("#amountOut").textContent="—";}
}
function startSwapQuoteRefresh(){
  swapAutoEnabled=true;swapQuoteCountdown=10;
  if(swapQuoteTimer)clearInterval(swapQuoteTimer);
  swapQuoteTimer=setInterval(async()=>{
    if(!swapAutoEnabled||!walletAccount||!$("#amountIn").value||Number($("#amountIn").value)<=0)return;
    swapQuoteCountdown=Math.max(0,swapQuoteCountdown-1);
    const counter=$("#rateCountdown");if(counter)counter.textContent=swapQuoteCountdown?`نرخ بعدی تا ${swapQuoteCountdown} ثانیه`:"در حال تازه‌سازی نرخ…";
    if(swapQuoteCountdown===0&&!swapQuoteBusy){swapQuoteBusy=true;try{await getQuote();}catch(e){$("#swapStatus").textContent="به‌روزرسانی نرخ ناموفق بود: "+e.message;swapQuoteCountdown=10;}finally{swapQuoteBusy=false;}}
  },1000);
}
$("#volumePercent").addEventListener("input",e=>setAmountFromVolume(e.target.value));
$("#amountIn").addEventListener("input",updateVolumeFromAmount);
["#fromAsset","#toAsset"].forEach(sel=>$(sel).addEventListener("change",()=>{swapAutoEnabled=false;if(swapQuoteTimer){clearInterval(swapQuoteTimer);swapQuoteTimer=null;}swapInputBalance=null;$("#volumePercent").value="0";$("#volumePercentLabel").textContent="0٪";syncSwapAssets();}));
$("#reverseSwap").onclick=()=>{const f=$("#fromAsset").value;$("#fromAsset").value=$("#toAsset").value;$("#toAsset").value=f;syncSwapAssets();};
syncSwapAssets();
$("#getQuote").onclick = async () => { try { await getQuote(); } catch (e) { $("#swapStatus").textContent = e.message; } };
$("#buildRoute").onclick = async () => { try { await buildRoute(); } catch (e) { $("#swapStatus").textContent = e.message; } };
$("#executeSwap").onclick = async () => { try { await executeSwap(); } catch (e) { console.error("Swap execution failed", e); } };
["#tokenIn", "#tokenOut", "#amountIn", "#slippage"].forEach(selector => $(selector).addEventListener("input", () => {
  if(selector==="#amountIn"||selector==="#slippage"){swapAutoEnabled=false;if(swapQuoteTimer){clearInterval(swapQuoteTimer);swapQuoteTimer=null;}}
  if (currentQuote) { currentQuote = null; preparedTx = null; $("#buildRoute").disabled = true; $("#executeSwap").disabled = true; $("#quoteResult").hidden = true; $("#amountOut").textContent = "—"; $("#swapRateInfo").textContent = "برای مقدار جدید، نرخ تازه دریافت کنید."; $("#swapStatus").textContent = "Inputs changed — request a fresh quote."; }
}));
const rewardInputs = { instagram_post: "#rewardInstagramPostUrl", instagram_story: "#rewardInstagramStoryUrl", x_post: "#rewardXUrl", youtube_video: "#rewardYoutubeUrl" };
async function loadRewards() {
  if (!walletAccount) { $("#rewardWallet").textContent = "Connect wallet first"; $("#rewardNotice").textContent = "Connect a BNB Chain wallet to check campaign eligibility."; return; }
  $("#rewardWallet").textContent = short(walletAccount);
  try {
    const r = await fetch("/api/rewards?wallet=" + encodeURIComponent(walletAccount)), d = await r.json();
    if (!r.ok) throw Error(d.error || "Could not load campaign");
    $("#rewardApproved").textContent = d.summary.approvedJimi + " JIMI";
    $("#rewardSubmitted").textContent = d.summary.submitted + " / 4";
    d.summary.tasks.forEach(t => { const el = $("#status-" + t.id); if (el) el.textContent = t.status === "available" ? "Available" : t.status.replaceAll("_", " "); const btn = document.querySelector(`[data-task="${t.id}"]`); if (btn) btn.disabled = t.status !== "available"; });
    $("#rewardNotice").textContent = d.note;
  } catch (e) { $("#rewardNotice").textContent = e.message; }
}
document.querySelectorAll(".reward-submit").forEach(button => button.addEventListener("click", async () => {
  if (!walletAccount) { alert("Connect your BNB Chain wallet first."); return; }
  const taskId = button.dataset.task, contentUrl = $(rewardInputs[taskId]).value.trim();
  button.disabled = true; button.textContent = "Submitting…";
  try {
    const r = await fetch("/api/rewards/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: walletAccount, taskId, contentUrl }) });
    const d = await r.json(); if (!r.ok) throw Error(d.error || "Submission failed");
    $("#rewardNotice").textContent = d.note; $("#" + "status-" + taskId).textContent = "Pending verification"; await loadRewards();
  } catch (e) { alert(e.message); button.disabled = false; }
  finally { button.textContent = "Submit"; }
}));
function applyLanguage() {
  const fa = lang === "fa";
  document.documentElement.dir = fa ? "rtl" : "ltr"; document.documentElement.lang = lang;
  $("#lang").textContent = fa ? "English" : "فارسی";
  $("#heading").innerHTML = fa ? "هوشمندی بازار، <em>شفاف‌تر.</em>" : 'Market intelligence, <em>made clearer.</em>';
  $("#subheading").textContent = fa ? "توکن‌های جدید، رشدها، ریزش‌ها و هشدارهای بازار را دنبال کنید. اطلاعات بازار تضمین امنیت یا سود نیست." : "Track new listings, price movers and market alerts. Data is informational, not a safety guarantee.";
  const labels = fa ? { notify:"فعال‌سازی اعلان", adminButton:"مدیریت", connectWallet:"اتصال کیف پول", refresh:"به‌روزرسانی بازار", viewAlerts:"مشاهده هشدارها", closeAdmin:"بستن", saveAdmin:"ذخیره تنظیمات", getQuote:"دریافت بهترین مسیر", buildRoute:"آماده‌سازی تراکنش", executeSwap:"اجرای تبدیل", disconnectWallet:"قطع نمایش کیف پول" } : { notify:"Enable alerts", adminButton:"Admin", connectWallet:walletAccount ? short(walletAccount) : "Connect wallet", refresh:"↻ Refresh data", viewAlerts:"View alerts", closeAdmin:"Close", saveAdmin:"Save settings", getQuote:"Get best route", buildRoute:"Prepare transaction", executeSwap:"Execute swap", disconnectWallet:"Disconnect view" };
  Object.entries(labels).forEach(([id, value]) => { if ($("#" + id)) $("#" + id).textContent = value; });
  const nav = fa ? { rewards:"✦ پاداش جیمی", overview:"◈ نمای کلی", new:"✦ استخرهای جدید", gainers:"↗ بیشترین رشد", losers:"↘ بیشترین ریزش", alerts:"♢ هشدارها", watch:"☆ علاقه‌مندی‌ها", wallet:"◉ کیف پول", swap:"⇄ تبدیل" } : { rewards:"✦ JIMI Rewards", overview:"◈ Overview", new:"✦ New pools", gainers:"↗ Gainers", losers:"↘ Losers", alerts:"♢ Alerts", watch:"☆ Watchlist", wallet:"◉ Wallet", swap:"⇄ Swap" };
  document.querySelectorAll(".nav").forEach(b => b.textContent = nav[b.dataset.tab]);
  $("#eyebrow").textContent = fa ? "شبکه هوشمند بایننس" : "BNB SMART CHAIN";
  document.querySelector("aside > .eyebrow").textContent = fa ? "فضای کاری" : "WORKSPACE";
  document.querySelector(".side-note p").textContent = fa ? "بازار را بررسی کنید، ریسک را بسنجید و با کیف پول خودتان معامله کنید." : "Discover markets. Review risk. Trade from your own wallet.";
  document.querySelector(".side-note small").textContent = fa ? "اجرای محلی · BSC" : "Local development · BSC";
  $("#search").placeholder = fa ? "جستجوی نام، نماد یا آدرس قرارداد…" : "Search name, symbol or contract…";
  $("#listTitle").textContent = fa ? ({ overview:"نمای کلی بازار", new:"استخرها و فهرست توکن‌های تازه", gainers:"بیشترین رشد ۲۴ ساعته", losers:"بیشترین ریزش ۲۴ ساعته", alerts:"هشدارهای بازار", watch:"فهرست علاقه‌مندی‌ها" }[tab] || "بازار") : ({ overview:"Market overview", new:"New pools & token listings", gainers:"Top 24h gainers · tracked set", losers:"Top 24h losers · tracked set", alerts:"Market alerts", watch:"Your watchlist" }[tab] || "Market");
  $("#listDesc").textContent = fa ? (tab === "new" ? `${market?.newTokenSource || "منبع توکن‌های تازه"} · ${newFeedDescription(true)}` : "داده‌ها بر اساس فهرست محدود توکن‌های شناسایی‌شده هستند و کل بازار را پوشش نمی‌دهند.") : (tab === "new" ? `${market?.newTokenSource || "New-pool feed"} · a new pool does not always mean a newly deployed token` : "Market discovery from a limited provider sample");
  const th = fa ? ["توکن / قرارداد", "قیمت", "تغییر ۲۴ساعت", "نقدینگی", "حجم ۲۴ساعت", "بررسی اولیه", ""] : ["TOKEN / CONTRACT", "PRICE", "24H CHANGE", "LIQUIDITY", "VOLUME 24H", "SCREENING", ""];
  document.querySelectorAll(".stat")[1].querySelector("small").textContent = fa ? "توکن‌های رصدشده" : "TRACKED TOKENS";
  document.querySelectorAll("thead th").forEach((el, i) => el.textContent = th[i]);
  $("#alertbar b").textContent = fa ? "هشدارهای بازار" : "Market alerts";
  $("#walletView h2").textContent = fa ? "کیف پول" : "Wallet";
  $("#walletView > p").textContent = fa ? "کیف پول خودتان را متصل کنید. جیمی دکس عبارت بازیابی یا کلید خصوصی نمی‌خواهد." : "Connect your own wallet. JIMI DEX never asks for a seed phrase or private key.";
  $("#walletView .feature-card h3").textContent = fa ? "اتصال غیرامانی کیف پول" : "Non-custodial wallet connection";
  $("#walletView .feature-card p").textContent = fa ? "برای خواندن آدرس عمومی و موجودی‌ها، کیف پول سازگار با EVM را متصل کنید." : "Connect an EVM wallet extension to read your public address and balances.";
  $("#walletView .section-head h2").textContent = fa ? "موجودی توکن‌ها" : "Token balances";
  $("#walletView .section-head p").textContent = fa ? "موجودی‌ها مستقیماً از شبکه BNB خوانده می‌شوند." : "Read directly from BNB Smart Chain. No private information is requested.";
  const assetHeaders = fa ? ["دارایی", "موجودی", "قرارداد"] : ["ASSET", "BALANCE", "CONTRACT"];
  document.querySelectorAll("#walletView thead th").forEach((el, i) => el.textContent = assetHeaders[i]);
  $("#swapView h2").textContent = fa ? "تبدیل" : "Swap";
  $("#swapIntro").textContent = fa ? (config?.swapsEnabled ? "اجرای معامله واقعی فعال است. فقط پس از تکمیل آزمایش‌ها و با آگاهی از خطر از دست‌رفتن دارایی و کارمزد شبکه ادامه دهید." : "جیمی دکس از نقدینگی استخرهای موجود BNB استفاده می‌کند و نیازی به تأمین نقدینگی اولیه ندارد. اجرای معامله به‌صورت پیش‌فرض خاموش است.") : (config?.swapsEnabled ? "LIVE SWAP EXECUTION IS ENABLED. Only continue if you have completed testnet checks and understand that real funds and gas are at risk." : "JIMI DEX routes through existing BSC DEX liquidity pools; it does not need to seed its own pools. Execution is disabled by default until testing and security checks are complete.");
  $("#swapFeeNote").textContent = fa ? `کارمزد ${config?.protocolFeePercent || "0.20"}٪ از توکن خروجی دریافت می‌شود، فقط اگر آدرس خزانه تنظیم و توسط تجمیع‌کننده تأیید شود.` : `The ${config?.protocolFeePercent || "0.20"}% fee is charged in the output token when the treasury is configured and the aggregator confirms it.`;
  $("#adminPanel h2").textContent = fa ? "تنظیمات مدیریت محلی" : "Local admin settings";
  $("#adminPanel .section-head p").textContent = fa ? "تنظیمات فقط روی همین رایانه ذخیره می‌شوند." : "Changes are saved on this computer only.";
  $("#footerStatus").textContent = fa ? (config?.swapsEnabled ? "داده‌ها: DexScreener و GeckoTerminal. بررسی قرارداد ممیزی امنیتی نیست. اجرای معامله فعال است و دارایی واقعی در معرض ریسک است." : "داده‌ها: DexScreener و GeckoTerminal. اطلاعات ممکن است ناقص باشد. بررسی قرارداد ممیزی امنیتی نیست. اجرای معامله به‌صورت پیش‌فرض خاموش است.") : (config?.swapsEnabled ? "Market data: DexScreener + GeckoTerminal. Basic contract checks are not an audit. JIMI DEX does not custody funds. LIVE SWAP EXECUTION IS ENABLED — real funds are at risk." : "Market data: DexScreener + GeckoTerminal. Metrics may be delayed or incomplete. Basic contract checks are not a security audit. JIMI DEX does not custody funds. Swap execution is disabled by default.");
}
$("#lang").onclick = () => { lang = lang === "en" ? "fa" : "en"; applyLanguage(); render(); };
discoverWalletProviders();activeWalletProvider=walletProvider();attachWalletEvents(activeWalletProvider);
if(activeWalletProvider){activeWalletProvider.request({method:"eth_accounts"}).then(accounts=>{if(accounts?.[0]){walletAccount=accounts[0];setWalletUi(true);refreshWallet();}}).catch(()=>{});}

setTab("swap");
loadConfig(); load(); setInterval(load, 120000);

/* v0.4.13 — double-balance Telegram airdrop registration (local, visible list) */
const TG_REG_KEY = "jimi_double_reg_v1";
function tgEsc(s){return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function loadTgRegs(){try{const r = JSON.parse(localStorage.getItem(TG_REG_KEY));return Array.isArray(r) ? r : [];}catch{return [];}}
function saveTgRegs(r){try{localStorage.setItem(TG_REG_KEY, JSON.stringify(r));}catch{}}
function renderTgRegs(){
  const rows = $("#tgRows"); if(!rows) return;
  const regs = loadTgRegs();
  $("#tgCount").textContent = regs.length;
  rows.innerHTML = regs.map((r, i) => `<tr><td>${i + 1}</td><td dir="ltr">${tgEsc(r.wallet)}</td><td dir="ltr">${tgEsc(r.tg)}</td><td dir="ltr">${tgEsc(r.date)}</td><td><button class="outline small-button" data-tgdel="${i}">❌</button></td></tr>`).join("") || `<tr><td colspan="5" class="empty">هنوز کسی ثبت نشده — اولین نفر باشید. · No registrations yet.</td></tr>`;
  rows.querySelectorAll("[data-tgdel]").forEach(b => b.onclick = () => {const r = loadTgRegs(); r.splice(Number(b.dataset.tgdel), 1); saveTgRegs(r); renderTgRegs();});
}
function tgSay(msg, ok){const m = $("#tgMsg"); if(!m) return; m.textContent = msg; m.className = "tg-msg " + (ok ? "ok" : "err");}
if($("#tgSave")) $("#tgSave").onclick = () => {
  const w = ($("#tgWallet").value || "").trim();
  const t = ($("#tgId").value || "").trim().replace(/^@+/, "");
  if(!/^0x[0-9a-fA-F]{40}$/.test(w)){tgSay("آدرس کیف پول معتبر نیست؛ باید با 0x شروع شود و ۴۰ کاراکتر هگز باشد. · Invalid BSC wallet address.", false);return;}
  if(!/^[A-Za-z0-9_]{3,}$/.test(t)){tgSay("آیدی تلگرام معتبر نیست (حداقل ۳ کاراکتر). · Invalid Telegram ID.", false);return;}
  const regs = loadTgRegs();
  if(regs.some(r => r.wallet.toLowerCase() === w.toLowerCase())){tgSay("این کیف پول قبلاً ثبت شده است. · This wallet is already registered.", false);return;}
  regs.unshift({wallet: w, tg: "@" + t, date: new Date().toLocaleString()});
  saveTgRegs(regs); renderTgRegs();
  $("#tgWallet").value = ""; $("#tgId").value = "";
  tgSay("✅ ثبت شد! عضویت شما در کانال بررسی و ایردراپ دوبرابر واریز می‌شود. · Registered! Your channel membership will be verified.", true);
};
if($("#tgClear")) $("#tgClear").onclick = () => {if(!loadTgRegs().length) return; if(confirm("همه ثبت‌نام‌ها پاک شوند؟ · Clear all registrations?")){saveTgRegs([]); renderTgRegs(); tgSay("", true);}};
if($("#tgExport")) $("#tgExport").onclick = () => {
  const regs = loadTgRegs(); if(!regs.length){tgSay("فهرست خالی است. · Nothing to export.", false);return;}
  const csv = "﻿wallet,telegram,date\n" + regs.map(r => `"${r.wallet}","${r.tg}","${(r.date || "").replace(/\"/g, "'")}"`).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], {type: "text/csv"})); a.download = "jimi-double-airdrop.csv"; a.click();
};
renderTgRegs();
