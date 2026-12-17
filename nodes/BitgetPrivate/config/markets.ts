import type { INodePropertyOptions } from 'n8n-workflow';

/**
 * Supported market keys.
 * New markets (e.g. 'stock', 'etf', 'metal', 'energy', 'fx', 'index') can be
 * added here and registered in MARKET_REGISTRY without modifying core logic.
 */
export type MarketKey = 'crypto';

export type ProductType = 'spot' | 'futures';

export type QuoteCoin = 'USDT' | 'USDC';

export type BitgetCategory = 'SPOT' | 'USDT-FUTURES' | 'USDC-FUTURES';

export type OrderType = 'limit' | 'market';

export type TimeInForce = 'gtc';

export type MarginMode = 'isolated';

export type SizingMode = 'value' | 'percentage';

export type CloseSizingMode = 'percentage';

export type FuturesSizingBasis = 'margin';

export type TpSlOrderType = 'limit';

export type CandleCloseMode = 'utc' | 'utc+8';

export type TradingHoursMode = '24/7' | 'scheduled';

export type OrderSide = 'buy' | 'sell';

export type PositionDirection = 'long' | 'short';

export type HoldMode = 'one_way_mode' | 'hedge_mode';

export interface MarketConfig {
	key: MarketKey;
	displayName: string;
	instrumentType: string;
	supportedProductTypes: ProductType[];
	supportedQuoteCoins: Record<ProductType, QuoteCoin[]>;
	candleCloseMode: CandleCloseMode;
	tradingHoursMode: TradingHoursMode;
	validateMarketOpen?: (now: Date) => void;
}

export interface OrderTypeConfig {
	key: OrderType;
	displayName: string;
	requiresLimitPrice: boolean;
	timeInForce?: TimeInForce;
}

export const PRODUCT_TYPE_DISPLAY_NAMES: Record<ProductType, string> = {
	spot: 'Spot',
	futures: 'Futures',
};

export const ORDER_TYPE_REGISTRY: Record<OrderType, OrderTypeConfig> = {
	limit: {
		key: 'limit',
		displayName: 'Limit',
		requiresLimitPrice: true,
		timeInForce: 'gtc',
	},
	market: {
		key: 'market',
		displayName: 'Market',
		requiresLimitPrice: false,
	},
};

export const SUPPORTED_MARGIN_MODES: readonly MarginMode[] = ['isolated'] as const;

export const SUPPORTED_TP_SL_ORDER_TYPES: readonly TpSlOrderType[] = ['limit'] as const;

export const EXCLUDED_SPOT_SELL_COINS = ['USDT', 'USDC'] as const;

export const MARKET_REGISTRY: Record<MarketKey, MarketConfig> = {
	crypto: {
		key: 'crypto',
		displayName: 'Crypto',
		instrumentType: 'crypto',
		supportedProductTypes: ['spot', 'futures'],
		supportedQuoteCoins: {
			spot: ['USDT', 'USDC'],
			futures: ['USDT', 'USDC'],
		},
		candleCloseMode: 'utc',
		tradingHoursMode: '24/7',
	},
};

export function getMarketConfig(market: string): MarketConfig {
	const config = MARKET_REGISTRY[market as MarketKey];
	if (!config) {
		const supported = Object.keys(MARKET_REGISTRY).join(', ');
		throw new Error(`Unsupported market '${market}'. Supported markets: ${supported}`);
	}
	return config;
}

export function validateMarketTradingHours(market: MarketKey, now: Date = new Date()): void {
	const config = getMarketConfig(market);
	if (config.tradingHoursMode === 'scheduled' && config.validateMarketOpen) {
		config.validateMarketOpen(now);
	}
}

export function resolveBitgetCategory(
	market: MarketKey,
	productType: ProductType,
	quoteCoin: QuoteCoin,
): BitgetCategory {
	const config = getMarketConfig(market);

	if (!config.supportedProductTypes.includes(productType)) {
		throw new Error(
			`Product type '${productType}' is not supported for market '${config.displayName}'`,
		);
	}

	const allowedQuoteCoins = config.supportedQuoteCoins[productType] ?? [];
	if (!allowedQuoteCoins.includes(quoteCoin)) {
		throw new Error(
			`Quote currency '${quoteCoin}' is not supported for ${config.displayName} ${productType}`,
		);
	}

	if (productType === 'spot') {
		return 'SPOT';
	}

	if (productType === 'futures' && quoteCoin === 'USDT') {
		return 'USDT-FUTURES';
	}

	if (productType === 'futures' && quoteCoin === 'USDC') {
		return 'USDC-FUTURES';
	}

	throw new Error(
		`Unable to resolve Bitget category for market '${market}', product type '${productType}', quote currency '${quoteCoin}'`,
	);
}

export const MARKET_OPTIONS: INodePropertyOptions[] = Object.values(MARKET_REGISTRY).map(
	(market) => ({
		name: market.displayName,
		value: market.key,
	}),
);
