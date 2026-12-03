# JIMI DEX 0.4.8

- Added a 0–100% input-balance slider to the Swap panel.
- Selecting a percentage fills the input amount automatically; manual amount edits update the slider indicator.
- When BNB is the input asset and 100% is selected, 0.003 BNB is reserved for network gas.
- Added a live quote refresh countdown in seconds; after the first successful quote, the route quote refreshes every 10 seconds to avoid excessive aggregator requests.
- Preserved the specific asset-validation error instead of replacing it with a generic message.
- Disabled static asset caching to prevent stale frontend code after deployment.
- Swap execution remains disabled by default; no wallet transaction is sent automatically.
