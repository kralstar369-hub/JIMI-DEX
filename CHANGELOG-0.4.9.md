# JIMI DEX 0.4.9 — Homepage Swap integration

- Moved the complete Swap panel onto the homepage so it is visible immediately instead of living behind a separate tab.
- Set Persian as the initial interface language and translated the primary Swap controls and homepage labels.
- Reworked the volume slider to calculate percentages from exact token base units.
- 100% now means 100% of the spendable input balance. Native BNB keeps a gas reserve calculated from the connected wallet gas price, with a conservative fallback; ERC-20 input is not incorrectly reduced by a BNB reserve.
- Displayed total and spendable balances separately and rejected quotes that exceed the spendable input balance.
- Corrected large-number rate calculations so localized thousands separators cannot produce a NaN conversion rate.
- Made KyberSwap response handling accept numeric or string success codes and boolean/string fee flags.
- Added mocked quote coverage for both BNB → USDT and USDT → BNB.
- Kept real transaction building and execution disabled by default pending live BNB Chain route/build and wallet-signing verification.

Validation: `npm run check` and `npm test` pass (12 tests). The quote tests use mocked KyberSwap responses; live aggregator connectivity and real on-chain execution were not verified in this environment.
