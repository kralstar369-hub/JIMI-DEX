# JIMI DEX v0.4.5 — Wallet & Swap Controls

- Added explicit TokenPocket-first injected-wallet detection, with MetaMask fallback.
- Added wallet connection directly in the Swap panel.
- Added account, network and disconnect event handling; stale quotes are invalidated when the wallet changes.
- Added live BNB / configured-token balance hints to both sides of the Swap panel.
- Fixed market Buy/Sell actions so selected market tokens populate the visible token selectors instead of being overwritten by the default pair.
- Added dynamic token options for market-list Buy/Sell actions.
- Kept private keys and seed phrases outside the app.
- Swap execution remains controlled by the local server setting; this build does not claim that a real swap has been executed or independently verified.
