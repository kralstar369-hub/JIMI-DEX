# JIMI DEX — Private BNB mainnet swap build 0.4.10

This build is configured for private owner testing on BNB Smart Chain mainnet. The desktop launcher enables the existing swap transaction path; this does **not** mean the path has been live-tested, audited, or that the JIMI token contract has been deployed. Do not treat this package as a public production exchange.

## Included in this build

- BNB Smart Chain market discovery using DexScreener's public API plus GeckoTerminal's BSC new-pools and top-volume-pools endpoints, for a broader but still limited tracked set of new pools, gainers/losers, liquidity/volume metrics, alerts and a local watchlist. Buy/Sell shortcuts prefill the selected token in the route-preview form.
- Basic wallet connection through an injected EVM wallet such as MetaMask. The app can switch to BNB Smart Chain and read the connected public address, native BNB balance, common BSC token balances (USDT, USDC, CAKE) and (if configured) JIMI ERC-20 balance.
- On-demand read-only BSC contract checks using an RPC endpoint: bytecode presence/size, standard ERC-20 metadata, total supply, `owner()` when exposed, `paused()` when exposed, and the EIP-1967 implementation slot. The result explicitly leaves taxes, sellability, source verification and honeypot status unknown because no transaction simulation or source audit is performed.
- No seed phrase or private key input/storage. Wallet reads are available by default; transaction signing requires an explicit wallet approval for each transaction.
- Local admin configuration endpoint for the protocol fee (default 0.20%), treasury address and deployed JIMI token address. Admin access is disabled unless `JIMI_ADMIN_PASSWORD` is set in the environment.
- A fixed-supply JIMI ERC-20 contract in `contracts/JIMI.sol` (1,000,000,000 JIMI; 18 decimals), built on OpenZeppelin Contracts 5.6.1. The constructor creates the initial supply once; no public mint function exists.
- JIMI Rewards one-time social campaign: Instagram post (30 JIMI), Instagram story (15), X post (20), YouTube video (50); maximum 115 JIMI per wallet across the whole campaign, with no daily reset. Submissions are stored in a local verification queue; task and content URL duplicates are blocked.
- Automated Node.js tests for address validation, fee-bearing quote/build flow (mocked aggregator), contract-check handling (mocked BSC RPC), market-data shaping and one-time rewards submission rules.

## Run on Windows 10/11

1. Install Node.js 22.13 or newer for the complete project and Hardhat 3 toolchain.
2. Extract the project folder.
3. Open PowerShell in that folder.
4. Run `npm test` and `npm run check` for the local server.
5. Run `npm install` to install the Hardhat 3 contract toolchain, then `npm run contracts:compile` and `npm run contracts:test`.
6. Run `npm start` and open `http://127.0.0.1:4173`.

To enable local admin configuration, run `scripts/set-admin-password.ps1` in PowerShell, then restart JIMI DEX. It stores a user-level environment variable; choose a unique password with at least 12 characters. For a one-session terminal launch, you can instead set `$env:JIMI_ADMIN_PASSWORD = "choose-a-long-unique-password"` before `npm start`.

The Admin button opens the local configuration panel. Never reuse an exchange password. The admin password is not stored in the browser after saving.

## Important limitations — read before using

- **Private mainnet swap execution is enabled by the `npm start` launcher by default.** Set `JIMI_ENABLE_SWAPS=false` in the hosting environment to disable it. Every swap requires a fresh KyberSwap quote, transaction build, wallet confirmation, gas estimation, explicit wallet signature, on-chain submission and receipt polling. This code path has not been verified with a successful live swap in this development environment; begin with a small amount and inspect the token, router, output, fee, slippage and gas in the wallet before signing.
- The 0.20% rate and owner-provided treasury address are configured in `data/config.json` and included in KyberSwap quote/build requests. Actual fee collection is unverified until a live transaction and treasury receipt are independently checked.
- BNB Smart Chain is the only supported network in this build. Ethereum support and WalletConnect are not integrated yet.
- **JIMI Rewards is a submission/eligibility prototype, not an automatic airdrop payout system.** The app validates platform URL domains and prevents duplicate task/content submissions per wallet, but it does not yet verify that the post is public, contains the referral link, remains online, or belongs to the wallet owner. Official Meta/X/YouTube OAuth/API integrations, signed wallet ownership challenges, admin review tooling, a secure payout signer/claim contract, treasury funding and end-to-end transfer tests are still required. No JIMI tokens are sent by this build. Instagram story verification may remain manual where official APIs do not expose the required story data.
- Live access to DexScreener, GeckoTerminal, KyberSwap and the public BSC RPC was not verified from this build environment. Automated tests use mocked provider responses; check connectivity from the target Windows PC before any launch.
- The market feed covers a limited provider-discovered set, not every BSC token or every DEX pair. Gainers/losers are not rankings of the whole chain. GeckoTerminal's “new pools” feed reports new liquidity pools, not necessarily newly deployed token contracts; its public API is beta and has a low request limit, so the app caches results and falls back to DexScreener profiles if unavailable. Gainers/losers combine only the top-volume GeckoTerminal sample and DexScreener-discovered tokens, not the whole BSC market.
- The list risk flags are basic liquidity/volume/trade-count heuristics. The separate contract check is read-only and limited; it does **not** simulate buy/sell, measure taxes, verify source code, inspect all privileged functions, prove LP locks, or guarantee safety.
- Browser notifications work only while the page is open.
- `contracts/JIMI.sol` is source code only. It has not yet been compiled in this environment, deployed, independently audited as part of this project or verified on a block explorer. OpenZeppelin's imported library is a separately maintained audited release, but that does not constitute an audit of JIMI's deployment or the full DEX. The Hardhat 3 compile/test commands are included but must be run in an environment that can install Hardhat and download the Solidity compiler. Deployment and treasury distribution are not included.
- The server binds to `0.0.0.0` by default for container hosting and uses the platform-provided `PORT`. For Railway, attach a persistent volume at `/app/data` and set `JIMI_DATA_DIR=/app/data`; otherwise the local JSON configuration and rewards queue can be lost when the service is redeployed. Public launch still needs security review, HTTPS, monitoring, rate limiting, backups and operational controls.
- Do not use real funds or deploy to mainnet based on this starter. Complete BSC testnet integration, unit/integration tests, transaction simulation, independent smart-contract audit and legal/compliance review first.

## Project structure

- `server.cjs` — local HTTP server, market API proxy and admin config API
- `public/` — browser interface, wallet reads and gated wallet transaction flow
- `contracts/JIMI.sol` — fixed-supply ERC-20 using OpenZeppelin Contracts
- `hardhat.config.js` and `test/JIMI.t.sol` — Hardhat 3 Solidity build/test setup
- `data/config.json` — local fee/treasury/token configuration
- `data/rewards.json` — local JIMI Rewards submission queue (created on first submission)
- `tests/` — Node.js built-in test suite

## Smart contract development toolchain

The full project and Hardhat 3 toolchain require Node.js 22.13 or newer. Contract compilation was not completed in the build environment because dependency installation timed out. See the [official Hardhat 3 setup guide](https://hardhat.org/docs/getting-started).

## Windows desktop shortcut (local browser app)

- Double-click `Install-JIMI-DEX.vbs` to install without leaving a visible command window, or run `scripts/install.ps1` from PowerShell. It copies the app into `%LOCALAPPDATA%\Programs\JIMI DEX` and creates a desktop shortcut.
- The shortcut launches the local server hidden and opens the app in the default browser. It is not a native Windows executable; it is a local web app launched from a desktop shortcut.
- Run `scripts/uninstall.ps1` to remove the installed app and shortcut. The original source folder is not removed.

## Aggregator route preview

- The market discovery layer combines the DexScreener API with GeckoTerminal's BSC `new_pools` and top-volume `pools` endpoints. GeckoTerminal documents its API as beta, with approximately 10 public calls per minute and one-minute caching: [GeckoTerminal API docs](https://api.geckoterminal.com/docs/index.html).
- The local server includes a quote/build integration for the KyberSwap Aggregator API on BSC (`/api/quote` and `/api/build`). The quote endpoint sends the configured fee as basis points in output currency and binds the quote to the connected wallet; build requests use a server-side quote record that expires after 10 seconds rather than trusting a client-supplied route object. This short TTL follows KyberSwap's guidance for route caching and RFQ quotes.
- The `npm start` command enables the private mainnet build/sign/send path unless `JIMI_ENABLE_SWAPS=false` is explicitly set. The path requires wallet approval and has not been live-tested end-to-end in this environment.
- The KyberSwap API requires an `X-Client-Id`; this build defaults to `JIMI-DEX`. Provider availability, terms, rate limits and integration behavior must be confirmed before launch. The basic contract check uses the configurable `BSC_RPC_URL` environment variable, defaulting to a public BSC RPC endpoint. A dedicated RPC URL can be stored as a Windows user environment variable; the desktop launcher reads it at startup. Public RPC availability and rate limits may vary.
- To obtain fee-bearing quotes, configure a treasury address and keep the fee at 20 bps (0.20%). Do not advertise fee collection as live until the exact route and fee path have been tested on a supported test environment and a controlled, independently reviewed transaction confirms receipt by the treasury on BSC.


## Railway deployment preparation (v0.4.5)

- `railway.toml` configures `npm start`, the `/api/health` health check and restart-on-failure.
- The server listens on `0.0.0.0` and the injected `PORT`.
- Attach a Railway Volume to this service with mount path `/app/data`, then set `JIMI_DATA_DIR=/app/data`. This is required to retain the JSON admin configuration and rewards submissions across deployments.
- Set a strong unique `JIMI_ADMIN_PASSWORD` in Railway Variables before exposing the service. Do not put secrets in GitHub.
- The `npm start` command enables private mainnet swap execution unless `JIMI_ENABLE_SWAPS=false` is set. Set it to `false` to disable signing/submission. A successful deployment is not proof of a successful live swap or an independent security audit.
