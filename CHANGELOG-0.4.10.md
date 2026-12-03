# JIMI DEX 0.4.10

- Enabled the existing KyberSwap BNB Chain transaction build/sign/submit flow for private mainnet testing when launched with `npm start`.
- `JIMI_ENABLE_SWAPS=false` remains the explicit emergency disable switch.
- Each swap still requires a fresh quote, transaction preparation, wallet confirmation, exact ERC-20 approval when needed, gas estimation, wallet signature and on-chain receipt confirmation.
- No claim of successful live execution: a real small-value swap must still be verified on BscScan.
