# JIMI DEX 0.4.6

- Added a server-side BNB Smart Chain RPC fallback for wallet BNB and ERC-20 balance reads when the in-app wallet provider RPC fails.
- The fallback only permits validated read-only `eth_getBalance` and `eth_call` requests; it cannot sign or submit transactions.
- Wallet signing and transaction submission remain inside TokenPocket/MetaMask.
