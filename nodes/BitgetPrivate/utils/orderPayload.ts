import type {
	BitgetCategory,
	HoldMode,
	OrderSide,
	OrderType,
	PositionDirection,
} from '../config/markets';
import type { BitgetPlaceOrderRequest } from '../transport/bitgetPrivateApi';
import type { TpSlInput } from './validation';
import {
	formatDecimalNumber,
	formatToPrecision,
	parsePositiveFloat,
	validateLimitPrice,
	validateTpSlOptions,
} from './validation';

export interface SpotBuyOrderPayloadInput extends TpSlInput {
	symbol: string;
	orderType: OrderType;
	qty: string | number;
	limitPrice?: number | string;
	pricePrecision?: number;
	clientOid?: string;
}

export interface SpotSellOrderPayloadInput {
	symbol: string;
	orderType: OrderType;
	qty: string | number;
	limitPrice?: number | string;
	pricePrecision?: number;
	clientOid?: string;
}

export interface FuturesIsolatedOrderPayloadInput extends TpSlInput {
	category: Exclude<BitgetCategory, 'SPOT'>;
	symbol: string;
	direction: PositionDirection;
	orderType: OrderType;
	qty: string | number;
	holdMode?: HoldMode | string;
	limitPrice?: number | string;
	pricePrecision?: number;
	clientOid?: string;
}

export interface FuturesClosePositionPayloadInput {
	category: Exclude<BitgetCategory, 'SPOT'>;
	symbol: string;
	direction: PositionDirection;
	orderType: OrderType;
	qty: string | number;
	holdMode?: HoldMode | string;
	limitPrice?: number | string;
	pricePrecision?: number;
	clientOid?: string;
}

function formatPriceValue(value: number, pricePrecision?: number): string {
	if (pricePrecision !== undefined) {
		return formatToPrecision(value, pricePrecision);
	}
	return formatDecimalNumber(value);
}

function normalizeQty(qty: string | number): string {
	const numericQty = parsePositiveFloat(qty, 'qty');
	if (typeof qty === 'string') {
		const trimmed = qty.trim();
		if (!/[eE]/.test(trimmed)) {
			return trimmed;
		}
	}
	return formatDecimalNumber(numericQty);
}

function buildTpSlFields(
	input: TpSlInput,
	triggerBy: 'market' | 'mark',
	pricePrecision?: number,
): Partial<BitgetPlaceOrderRequest> {
	const { takeProfit, stopLoss } = validateTpSlOptions(input);

	return {
		...(takeProfit
			? {
					takeProfit: formatPriceValue(takeProfit.triggerPrice, pricePrecision),
					tpTriggerBy: triggerBy,
					tpOrderType: 'limit' as const,
					tpLimitPrice: formatPriceValue(takeProfit.limitPrice, pricePrecision),
				}
			: {}),
		...(stopLoss
			? {
					stopLoss: formatPriceValue(stopLoss.triggerPrice, pricePrecision),
					slTriggerBy: triggerBy,
					slOrderType: 'limit' as const,
					slLimitPrice: formatPriceValue(stopLoss.limitPrice, pricePrecision),
				}
			: {}),
	};
}

function validateFuturesTargetParams(
	category: Exclude<BitgetCategory, 'SPOT'>,
	symbol: string,
	direction: PositionDirection,
): string {
	if (category !== 'USDT-FUTURES' && category !== 'USDC-FUTURES') {
		throw new Error(
			`Invalid Futures category '${String(category)}': expected 'USDT-FUTURES' or 'USDC-FUTURES'`,
		);
	}

	const trimmedSymbol = symbol.trim();
	if (!trimmedSymbol) {
		throw new Error('Symbol is required to build a Futures order payload');
	}

	if (direction !== 'long' && direction !== 'short') {
		throw new Error(
			`Invalid position direction '${String(direction)}': expected 'long' or 'short'`,
		);
	}

	return trimmedSymbol;
}

function buildSpotBaseOrderPayload(
	side: OrderSide,
	input: SpotSellOrderPayloadInput,
): BitgetPlaceOrderRequest {
	const symbol = input.symbol.trim();
	if (!symbol) {
		throw new Error('Symbol is required to build a Spot order payload');
	}

	const qty = normalizeQty(input.qty);
	const validatedLimitPrice = validateLimitPrice(input.limitPrice, input.orderType);

	return {
		category: 'SPOT',
		symbol,
		side,
		orderType: input.orderType,
		qty,
		...(validatedLimitPrice !== undefined
			? {
					price: formatPriceValue(validatedLimitPrice, input.pricePrecision),
					timeInForce: 'gtc' as const,
				}
			: {}),
		...(input.clientOid && input.clientOid.trim() !== ''
			? { clientOid: input.clientOid.trim() }
			: {}),
	};
}

export function buildSpotBuyOrderPayload(input: SpotBuyOrderPayloadInput): BitgetPlaceOrderRequest {
	const basePayload = buildSpotBaseOrderPayload('buy', input);
	const tpSlFields = buildTpSlFields(input, 'market', input.pricePrecision);

	return {
		...basePayload,
		...tpSlFields,
	};
}

export function buildSpotSellOrderPayload(
	input: SpotSellOrderPayloadInput,
): BitgetPlaceOrderRequest {
	return buildSpotBaseOrderPayload('sell', input);
}

export function buildFuturesIsolatedOrderPayload(
	input: FuturesIsolatedOrderPayloadInput,
): BitgetPlaceOrderRequest {
	const symbol = validateFuturesTargetParams(input.category, input.symbol, input.direction);
	const qty = normalizeQty(input.qty);
	const validatedLimitPrice = validateLimitPrice(input.limitPrice, input.orderType);
	const tpSlFields = buildTpSlFields(input, 'mark', input.pricePrecision);

	return {
		category: input.category,
		symbol,
		side: input.direction === 'long' ? 'buy' : 'sell',
		orderType: input.orderType,
		marginMode: 'isolated',
		qty,
		...(input.holdMode === 'hedge_mode' ? { posSide: input.direction } : {}),
		...(validatedLimitPrice !== undefined
			? {
					price: formatPriceValue(validatedLimitPrice, input.pricePrecision),
					timeInForce: 'gtc' as const,
				}
			: {}),
		...tpSlFields,
		...(input.clientOid && input.clientOid.trim() !== ''
			? { clientOid: input.clientOid.trim() }
			: {}),
	};
}

export function buildFuturesClosePositionPayload(
	input: FuturesClosePositionPayloadInput,
): BitgetPlaceOrderRequest {
	const symbol = validateFuturesTargetParams(input.category, input.symbol, input.direction);
	const qty = normalizeQty(input.qty);
	const validatedLimitPrice = validateLimitPrice(input.limitPrice, input.orderType);

	return {
		category: input.category,
		symbol,
		side: input.direction === 'long' ? 'sell' : 'buy',
		orderType: input.orderType,
		marginMode: 'isolated',
		qty,
		...(input.holdMode === 'hedge_mode'
			? { posSide: input.direction }
			: { reduceOnly: 'yes' as const }),
		...(validatedLimitPrice !== undefined
			? {
					price: formatPriceValue(validatedLimitPrice, input.pricePrecision),
					timeInForce: 'gtc' as const,
				}
			: {}),
		...(input.clientOid && input.clientOid.trim() !== ''
			? { clientOid: input.clientOid.trim() }
			: {}),
	};
}
