# JIMI DEX — Production readiness checklist

This checklist is intentionally explicit. A checked item means evidence exists; a planned or coded feature is not counted as complete.

## Completed in the current development build

- [x] Local BSC market dashboard with provider fallback and cached market data
- [x] GeckoTerminal new-pool discovery and top-volume-pool sample
- [x] DexScreener tracked-token metrics and gainers/losers sample
- [x] Basic read-only BSC contract checks with explicit unknown states for taxes and sellability
- [x] Injected-wallet connection, common BSC token balances and gated transaction flow
- [x] Server-side KyberSwap quote/build proxy with short-lived wallet-bound quotes
- [x] Optional wallet execution code path with exact-amount approvals, gas estimation and receipt polling; disabled by default and not live-tested
- [x] Fee parameters validated against the returned quote summary
- [x] Admin configuration protected by a local environment password
- [x] JIMI fixed-supply ERC-20 source based on OpenZeppelin
- [x] Eleven automated Node.js tests passing in the development container
- [x] Windows hidden launcher, installer script and desktop shortcut setup
- [x] Private BSC mainnet swap-testing mode enabled by the Windows launcher at the owner’s request
- [x] Owner treasury address configured in the local app settings
- [x] JIMI Rewards one-time campaign UI and local submission queue with duplicate-task/content protection (no automatic verification or payout)

## Required before treating real swaps as verified or opening to the public

- [ ] Install the pinned toolchain and compile JIMI with Hardhat 3
- [ ] Run Solidity tests and add fuzz/property tests
- [ ] Deploy JIMI to BSC testnet and verify the source on the explorer
- [ ] Configure a test treasury and validate the 20 bps fee on real aggregator quotes
- [ ] End-to-end test ERC-20 allowance checks and exact-amount approvals
- [ ] End-to-end test wallet signing, submission, receipt tracking and revert handling
- [ ] Test native BNB and ERC-20 swaps, failures, reverts, slippage and expired quotes
- [ ] Independently verify the aggregator's fee path and actual treasury receipt
- [ ] Run independent smart-contract and application security reviews
- [ ] Add monitoring, abuse controls, backups and incident response

## Planned but not implemented features

- [ ] WalletConnect / mobile wallet support
- [ ] Ethereum network support
- [ ] Official Meta/X/YouTube OAuth/API integrations and story-verification fallback
- [ ] Signed wallet-ownership challenge and anti-Sybil controls for rewards
- [ ] Admin review dashboard, payout signer/claim contract and end-to-end token distribution

## Required before public launch

- [ ] Deploy to maintained hosting with HTTPS and a domain
- [ ] Move admin configuration to a secure production secret manager
- [ ] Add server-side rate limiting, structured logs and monitoring
- [ ] Complete legal, consumer-protection, privacy and jurisdiction review
- [ ] Publish clear risk, fee, slippage and third-party-provider disclosures

**Current status:** private mainnet swap-testing mode is enabled by the Windows launcher at the owner’s request. Wallet reads, market discovery, route previews and a transaction execution code path are implemented, but live TokenPocket/KyberSwap execution, actual treasury fee receipt, contract deployment and independent security review remain unverified. This is not a public production release.
