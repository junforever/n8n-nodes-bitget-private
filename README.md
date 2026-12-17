# n8n-nodes-bitget-private

This is an n8n community node package for placing Spot and Futures orders via the [Bitget API v3 (Unified Trading Account)](https://www.bitget.com/api-doc/uta/intro).

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation.

```bash
npm install n8n-nodes-bitget-private
```

## Credentials

Configure **Bitget Private API** (`bitgetPrivateApi`) credentials with:

- **Environment**:
  - `Demo Trading (Simulation)` (default): Sends `paptrading: 1` on every authenticated request.
  - `Production (Real Money)`: Executes orders against real account funds (displays a production warning notice).
- **API Key**, **API Secret**, and **Passphrase**: Bitget Unified Trading Account (UTA) API v3 credentials with UTA read/trade permissions.

All private requests are signed with HMAC-SHA256 Base64 (`timestamp + METHOD + requestPath + (?query) + bodyString`) and validated against `https://api.bitget.com/api/v3/account/settings` (`code === '00000'`).

### Demo Trading Setup (Unified Trading Account)

Before testing orders with `Environment` set to **Demo Trading (Simulation)**, make sure your Bitget Demo account has simulated funds allocated inside the **Unified Trading Account (UTA)**:

1. Log in to Bitget and switch to **Bitget Demo** mode.
2. Create a **system-generated** API key inside Demo mode (Demo API keys are separate from Production API keys) and enter its **API Key**, **Secret Key** (in `API Secret`), and **Passphrase** in the n8n credential.
3. Navigate to **Accounts** → **Unified Trading Account** (*Cuentas → Cuenta de trading unificada*).
4. Click the **Adjust demo trading funds** (*Ajustar fondos para demo trading*) button in the top-right corner and select the amounts you want to credit (for example, `USDT`, `USDC`, `BTC`, or `ETH`).

> **Why is this required?** This node operates exclusively on **Bitget API v3 (UTA)** (`GET /api/v3/account/assets` and `POST /api/v3/trade/place-order`). Demo trading reads available balances **only** from the **Unified Trading Account**. If simulated funds exist only in the general Assets overview or classic Spot/Futures/Funding wallets, the node will report an available balance of `0` until funds are allocated inside the Unified Trading Account.

## Included Node

### Bitget Private (`bitgetPrivate`)

Action node (`usableAsTool: true`) supporting Bitget API v3 UTA trading across two resources:

- **Spot (`Open Order`)**: Places Spot buy orders (`category: 'SPOT'`, `side: 'buy'`) in `Limit` (`gtc`) or `Market` mode with fixed quote value or account balance percentage sizing and optional Limit Take Profit / Stop Loss parameters.
- **Spot (`Sell Asset`)**: Sells currently held Spot assets (`category: 'SPOT'`, `side: 'sell'`) loaded dynamically from `/api/v3/account/assets` (excluding `USDT` and `USDC`, displaying live available/locked balances) in `Limit` (`gtc`) or `Market` mode with fixed base quantity or percentage sizing and explicit rejection when open orders lock the requested balance.
- **Futures (`Open Order`)**: Places Isolated-margin perpetual Futures orders (`USDT-FUTURES` or `USDC-FUTURES`) in `Long` or `Short` direction with dynamically loaded per-symbol leverage (`minLeverage`..`maxLeverage` from `/api/v3/market/instruments`), automatic `holdMode` detection (`one_way_mode` vs `hedge_mode`), pre-order balance verification, and optional Limit Take Profit / Stop Loss parameters.
- **Futures (`Close Position`)**: Closes open Isolated-margin Futures positions (`USDT-FUTURES` or `USDC-FUTURES`) queried from `/api/v3/position/current-position` in `Limit` (`gtc`) or `Market` mode (`1..100%` of position size), automatically setting `posSide` in `hedge_mode` or `reduceOnly: 'yes'` in `one_way_mode`, and rejecting when frozen contracts in open orders block the requested close amount.

## Compatibility

- Built for n8n 3.0+ with `@n8n/node-cli` and `n8nNodesApiVersion: 1`.
- Supports `usableAsTool: true` for AI agent workflows.
- Uses Bitget API v3 (`/api/v3/*`) exclusively and Node.js Web Crypto (`globalThis.crypto.subtle`) with zero external runtime dependencies.

## Development

```bash
# Install dependencies
npm install

# Run local n8n instance with live reload (requires Docker or Podman)
npm run dev

# Lint with official n8n community node rules
npm run lint

# Auto-fix lint issues
npm run lint:fix

# Build TypeScript and copy node assets into dist/
npm run build

# Run unit tests
npm test
```

## Architecture

- `credentials/BitgetPrivateApi.credentials.ts`: Bitget API v3 UTA credential definition and HMAC-SHA256 request signing.
- `nodes/BitgetPrivate/methods/credentialTest.ts`: Programmatic credential test (`testedBy`) using the shared HMAC-SHA256 signer and surfacing exact Bitget API error codes/messages.
- `nodes/BitgetPrivate/BitgetPrivate.node.ts`: Action node entry point.
- `nodes/BitgetPrivate/config/markets.ts`: Extensible market registry, order types, margin modes, and category resolution.
- `nodes/BitgetPrivate/transport/signing.ts`: Pure Web Crypto HMAC-SHA256 prehash/signature and URL/body normalization helpers.
- `nodes/BitgetPrivate/transport/bitgetPrivateApi.ts`: Bitget v3 public and authenticated REST transport layer using `NodeApiError`.
- `nodes/BitgetPrivate/methods/loadOptions.ts`: Dynamic dropdown loaders (`getQuoteCoins`, `getAssets`, `getHeldSpotAssets`, `getLeverageOptions`).
- `nodes/BitgetPrivate/utils/`: Pure order validation, quantity/precision sizing, and Bitget v3 payload builders.
- `nodes/BitgetPrivate/actions/`: Resource definitions, shared order fields, Spot (`openOrder`, `sellAsset`) and Futures (`openOrder`, `closePosition`) operations, and execution router.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- [Bitget API v3 UTA documentation](https://www.bitget.com/api-doc/uta/intro)

## License

[MIT](https://github.com/junforever/n8n-nodes-bitget-private/blob/main/LICENSE.md)
