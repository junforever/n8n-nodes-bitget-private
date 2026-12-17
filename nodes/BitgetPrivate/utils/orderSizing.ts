import type {
	CloseSizingMode,
	FuturesSizingBasis,
	OrderType,
	QuoteCoin,
	SizingMode,
} from '../config/markets';
import type { BitgetInstrument, BitgetPositionItem } from '../transport/bitgetPrivateApi';
import {
	addDecimals,
	computePercentageQuoteAmount,
	divideAndFloorToStepAndPrecision,
	floorToPrecision,
	formatDecimalNumber,
	formatToPrecision,
	multiplyDecimals,
	parsePositiveFloat,
	validateAmountValue,
	validateAvailableBalance,
	validateBalancePercentage,
	validateLimitPrice,
	validateSellOrCloseAvailable,
} from './validation';

export type QtyUnit = 'quote' | 'base';

export interface TargetQuoteInput {
	sizingMode: SizingMode;
	availableBalance: number;
	amountValue?: number | string;
	balancePercentage?: number | string;
	quoteCoin?: QuoteCoin | string;
}

export interface TargetQuoteResult {
	targetQuoteAmount: number;
	sizingMode: SizingMode;
	availableBalance: number;
}

export interface SpotOrderSizingInput {
	instrument: BitgetInstrument;
	orderType: OrderType;
	sizingMode: SizingMode;
	availableBalance: number;
	amountValue?: number | string;
	balancePercentage?: number | string;
	limitPrice?: number | string;
	quoteCoin?: QuoteCoin | string;
}

export interface FuturesOrderSizingInput {
	instrument: BitgetInstrument;
	orderType: OrderType;
	sizingMode: SizingMode;
	availableBalance: number;
	leverage: number | string;
	sizingBasis?: FuturesSizingBasis;
	amountValue?: number | string;
	balancePercentage?: number | string;
	limitPrice?: number | string;
	tickerLastPrice?: number | string;
	quoteCoin?: QuoteCoin | string;
}

export interface SpotSellOrderSizingInput {
	instrument: BitgetInstrument;
	orderType?: OrderType;
	sizingMode: SizingMode;
	amountValue?: number | string;
	balancePercentage?: number | string;
	availableBalance: number;
	lockedBalance: number;
	referencePrice: number | string;
}

export interface FuturesCloseOrderSizingInput {
	instrument: BitgetInstrument;
	position: BitgetPositionItem;
	orderType: OrderType;
	closeSizingMode: CloseSizingMode;
	closePercentage: number | string;
	referencePrice: number | string;
}

export interface OrderSizingResult {
	qty: string;
	numericQty: number;
	qtyUnit: QtyUnit;
	targetQuoteAmount: number;
	estimatedQuoteAmount: number;
	precision: number;
	referencePrice?: number;
	notionalQuote?: number;
	leverage?: number;
	sizingBasis?: FuturesSizingBasis;
}

const DEFAULT_QUOTE_PRECISION = 2;
const DEFAULT_BASE_PRECISION = 8;

function parseOptionalPrecision(rawValue: string | undefined): number | undefined {
	if (rawValue === undefined || rawValue.trim() === '') {
		return undefined;
	}
	const parsed = Number(rawValue.trim());
	if (!Number.isInteger(parsed) || parsed < 0) {
		return undefined;
	}
	return parsed;
}

function parseOptionalPositiveBound(rawValue: string | undefined): number | undefined {
	if (rawValue === undefined || rawValue.trim() === '') {
		return undefined;
	}
	const parsed = Number(rawValue.trim());
	if (!Number.isFinite(parsed) || parsed <= 0) {
		return undefined;
	}
	return parsed;
}

function inferPrecisionFromStep(step: number | undefined): number | undefined {
	if (step === undefined) {
		return undefined;
	}
	const formatted = formatDecimalNumber(step);
	const dotIndex = formatted.indexOf('.');
	return dotIndex === -1 ? 0 : formatted.length - dotIndex - 1;
}

function floorInstrumentBaseQty(
	numerator: number,
	denominator: number,
	instrument: BitgetInstrument,
): { numericValue: number; formattedValue: string; effectivePrecision: number } {
	const quantityMultiplier = parseOptionalPositiveBound(instrument.quantityMultiplier);
	const parsedQuantityPrecision = parseOptionalPrecision(instrument.quantityPrecision);
	const effectivePrecision =
		parsedQuantityPrecision ??
		inferPrecisionFromStep(quantityMultiplier) ??
		DEFAULT_BASE_PRECISION;

	const { numericValue, formattedValue } = divideAndFloorToStepAndPrecision(
		numerator,
		denominator,
		quantityMultiplier,
		parsedQuantityPrecision ?? (quantityMultiplier === undefined ? DEFAULT_BASE_PRECISION : undefined),
	);

	return { numericValue, formattedValue, effectivePrecision };
}

function parseNonNegativePositionField(rawValue: string | undefined, fieldName: string): number {
	if (rawValue === undefined || rawValue.trim() === '') {
		return 0;
	}
	const parsed = Number(rawValue.trim());
	if (!Number.isFinite(parsed) || parsed < 0) {
		throw new Error(`Invalid position ${fieldName}: '${rawValue}'`);
	}
	return parsed;
}

function validateBaseOrderBounds(params: {
	instrument: BitgetInstrument;
	orderType: OrderType;
	qty: number;
	formattedQty: string;
	estimatedQuoteAmount: number;
	quoteCoin: string;
}): void {
	const { instrument, orderType, qty, formattedQty, estimatedQuoteAmount, quoteCoin } = params;

	const minOrderQty = parseOptionalPositiveBound(instrument.minOrderQty);
	if (minOrderQty !== undefined && qty < minOrderQty) {
		throw new Error(
			`Calculated order quantity ${formattedQty} ${instrument.baseCoin} is below minimum order quantity ${formatDecimalNumber(minOrderQty)} ${instrument.baseCoin} for ${instrument.symbol}`,
		);
	}

	const maxOrderQty = parseOptionalPositiveBound(instrument.maxOrderQty);
	const maxMarketOrderQty = parseOptionalPositiveBound(instrument.maxMarketOrderQty);
	const effectiveMaxQty =
		orderType === 'market' ? (maxMarketOrderQty ?? maxOrderQty) : maxOrderQty;

	if (effectiveMaxQty !== undefined && qty > effectiveMaxQty) {
		throw new Error(
			`Calculated order quantity ${formattedQty} ${instrument.baseCoin} exceeds maximum order quantity ${formatDecimalNumber(effectiveMaxQty)} ${instrument.baseCoin} for ${instrument.symbol}`,
		);
	}

	const minOrderAmount = parseOptionalPositiveBound(instrument.minOrderAmount);
	if (minOrderAmount !== undefined && estimatedQuoteAmount < minOrderAmount) {
		throw new Error(
			`Calculated order notional ${formatDecimalNumber(estimatedQuoteAmount)} ${quoteCoin} is below minimum order amount ${formatDecimalNumber(minOrderAmount)} ${quoteCoin} for ${instrument.symbol}`,
		);
	}
}

export function computeTargetQuoteAmount(input: TargetQuoteInput): TargetQuoteResult {
	const coinLabel = input.quoteCoin ? ` ${input.quoteCoin}` : '';
	if (!Number.isFinite(input.availableBalance) || input.availableBalance <= 0) {
		throw new Error(
			`Insufficient${coinLabel} balance: available balance must be greater than 0 (current: ${String(input.availableBalance)})`,
		);
	}

	let targetQuoteAmount: number;

	if (input.sizingMode === 'value') {
		const validatedAmount = validateAmountValue(input.amountValue);
		validateAvailableBalance(validatedAmount, input.availableBalance, input.quoteCoin);
		targetQuoteAmount = validatedAmount;
	} else if (input.sizingMode === 'percentage') {
		const validatedPercentage = validateBalancePercentage(input.balancePercentage);
		targetQuoteAmount = computePercentageQuoteAmount(
			input.availableBalance,
			validatedPercentage,
		);
		if (!Number.isFinite(targetQuoteAmount) || targetQuoteAmount <= 0) {
			throw new Error(
				`Computed target quote amount (${String(targetQuoteAmount)}) must be greater than 0`,
			);
		}
		validateAvailableBalance(targetQuoteAmount, input.availableBalance, input.quoteCoin);
	} else {
		throw new Error(`Unsupported sizing mode '${String(input.sizingMode)}'`);
	}

	return {
		targetQuoteAmount,
		sizingMode: input.sizingMode,
		availableBalance: input.availableBalance,
	};
}

export function computeFuturesNotionalQuote(
	targetQuoteAmount: number,
	leverage: number,
	sizingBasis: FuturesSizingBasis = 'margin',
): number {
	if (!Number.isFinite(targetQuoteAmount) || targetQuoteAmount <= 0) {
		throw new Error(
			`Invalid targetQuoteAmount: must be greater than 0, received '${String(targetQuoteAmount)}'`,
		);
	}
	if (!Number.isFinite(leverage) || leverage <= 0) {
		throw new Error(`Invalid leverage: must be greater than 0, received '${String(leverage)}'`);
	}

	if (sizingBasis === 'margin') {
		return multiplyDecimals(targetQuoteAmount, leverage);
	}

	throw new Error(`Unsupported futures sizing basis '${String(sizingBasis)}'`);
}

export function calculateSpotOrderSize(input: SpotOrderSizingInput): OrderSizingResult {
	const quoteCoin = input.quoteCoin ?? input.instrument.quoteCoin;
	const { targetQuoteAmount } = computeTargetQuoteAmount({
		sizingMode: input.sizingMode,
		availableBalance: input.availableBalance,
		amountValue: input.amountValue,
		balancePercentage: input.balancePercentage,
		quoteCoin,
	});

	if (input.orderType === 'market') {
		const quotePrecision =
			parseOptionalPrecision(input.instrument.quotePrecision) ?? DEFAULT_QUOTE_PRECISION;
		const flooredQuoteQty = floorToPrecision(targetQuoteAmount, quotePrecision);
		const formattedQty = formatToPrecision(flooredQuoteQty, quotePrecision);

		if (flooredQuoteQty <= 0) {
			throw new Error(
				`Order quote quantity rounded to 0 at quote precision ${quotePrecision} for ${input.instrument.symbol}`,
			);
		}

		const minOrderAmount = parseOptionalPositiveBound(input.instrument.minOrderAmount);
		if (minOrderAmount !== undefined && flooredQuoteQty < minOrderAmount) {
			throw new Error(
				`Order amount ${formattedQty} ${quoteCoin} is below minimum order amount ${formatDecimalNumber(minOrderAmount)} ${quoteCoin} for ${input.instrument.symbol}`,
			);
		}

		const maxMarketOrderAmount = parseOptionalPositiveBound(
			input.instrument.maxMarketOrderAmount,
		);
		if (maxMarketOrderAmount !== undefined && flooredQuoteQty > maxMarketOrderAmount) {
			throw new Error(
				`Order amount ${formattedQty} ${quoteCoin} exceeds maximum market order amount ${formatDecimalNumber(maxMarketOrderAmount)} ${quoteCoin} for ${input.instrument.symbol}`,
			);
		}

		return {
			qty: formattedQty,
			numericQty: flooredQuoteQty,
			qtyUnit: 'quote',
			targetQuoteAmount,
			estimatedQuoteAmount: flooredQuoteQty,
			precision: quotePrecision,
		};
	}

	const validatedLimitPrice = validateLimitPrice(input.limitPrice, 'limit');
	if (validatedLimitPrice === undefined) {
		throw new Error('Limit price is required for Spot Limit orders');
	}

	const { numericValue: baseQty, formattedValue: formattedQty, effectivePrecision } =
		floorInstrumentBaseQty(targetQuoteAmount, validatedLimitPrice, input.instrument);

	if (baseQty <= 0) {
		throw new Error(
			`Calculated base quantity rounded to 0 for ${input.instrument.symbol} at limit price ${formatDecimalNumber(validatedLimitPrice)}`,
		);
	}

	const estimatedQuoteAmount = multiplyDecimals(baseQty, validatedLimitPrice);
	validateBaseOrderBounds({
		instrument: input.instrument,
		orderType: input.orderType,
		qty: baseQty,
		formattedQty,
		estimatedQuoteAmount,
		quoteCoin,
	});

	return {
		qty: formattedQty,
		numericQty: baseQty,
		qtyUnit: 'base',
		targetQuoteAmount,
		estimatedQuoteAmount,
		precision: effectivePrecision,
		referencePrice: validatedLimitPrice,
	};
}

export function calculateFuturesOrderSize(input: FuturesOrderSizingInput): OrderSizingResult {
	const quoteCoin = input.quoteCoin ?? input.instrument.quoteCoin;
	const { targetQuoteAmount } = computeTargetQuoteAmount({
		sizingMode: input.sizingMode,
		availableBalance: input.availableBalance,
		amountValue: input.amountValue,
		balancePercentage: input.balancePercentage,
		quoteCoin,
	});

	const validatedLeverage = parsePositiveFloat(input.leverage, 'leverage');
	const sizingBasis: FuturesSizingBasis = input.sizingBasis ?? 'margin';

	const referencePrice =
		input.orderType === 'limit'
			? validateLimitPrice(input.limitPrice, 'limit')
			: parsePositiveFloat(input.tickerLastPrice, 'ticker lastPrice');

	if (referencePrice === undefined) {
		throw new Error(`Reference price is required for Futures ${input.orderType} orders`);
	}

	const notionalQuote = computeFuturesNotionalQuote(
		targetQuoteAmount,
		validatedLeverage,
		sizingBasis,
	);

	const { numericValue: baseQty, formattedValue: formattedQty, effectivePrecision } =
		floorInstrumentBaseQty(notionalQuote, referencePrice, input.instrument);

	if (baseQty <= 0) {
		throw new Error(
			`Calculated base quantity rounded to 0 for ${input.instrument.symbol} at reference price ${formatDecimalNumber(referencePrice)}`,
		);
	}

	const estimatedQuoteAmount = multiplyDecimals(baseQty, referencePrice);
	validateBaseOrderBounds({
		instrument: input.instrument,
		orderType: input.orderType,
		qty: baseQty,
		formattedQty,
		estimatedQuoteAmount,
		quoteCoin,
	});

	return {
		qty: formattedQty,
		numericQty: baseQty,
		qtyUnit: 'base',
		targetQuoteAmount,
		estimatedQuoteAmount,
		precision: effectivePrecision,
		referencePrice,
		notionalQuote,
		leverage: validatedLeverage,
		sizingBasis,
	};
}

export function calculateSpotSellOrderSize(input: SpotSellOrderSizingInput): OrderSizingResult {
	const validatedRefPrice = parsePositiveFloat(input.referencePrice, 'referencePrice');
	const orderType: OrderType = input.orderType ?? 'market';
	const lockedBalance = input.lockedBalance;

	let requestedRaw: number;
	if (input.sizingMode === 'value') {
		requestedRaw = validateAmountValue(input.amountValue);
	} else if (input.sizingMode === 'percentage') {
		const percentage = validateBalancePercentage(input.balancePercentage);
		const totalHolding =
			Number.isFinite(input.availableBalance) &&
			input.availableBalance >= 0 &&
			Number.isFinite(lockedBalance) &&
			lockedBalance >= 0
				? addDecimals(input.availableBalance, lockedBalance)
				: 0;
		requestedRaw =
			totalHolding > 0 ? computePercentageQuoteAmount(totalHolding, percentage) : 0;
	} else {
		throw new Error(`Unsupported sizing mode '${String(input.sizingMode)}'`);
	}

	validateSellOrCloseAvailable({
		requestedAmount: requestedRaw,
		availableAmount: input.availableBalance,
		lockedAmount: lockedBalance,
		assetLabel: input.instrument.baseCoin,
		actionLabel: 'sell',
		sizingMode: input.sizingMode,
	});

	const { numericValue: baseQty, formattedValue: formattedQty, effectivePrecision } =
		floorInstrumentBaseQty(requestedRaw, 1, input.instrument);

	if (baseQty <= 0) {
		throw new Error(
			`Calculated sell quantity rounded to 0 for ${input.instrument.symbol} (${input.instrument.baseCoin})`,
		);
	}

	const estimatedQuoteAmount = multiplyDecimals(baseQty, validatedRefPrice);
	validateBaseOrderBounds({
		instrument: input.instrument,
		orderType,
		qty: baseQty,
		formattedQty,
		estimatedQuoteAmount,
		quoteCoin: input.instrument.quoteCoin,
	});

	return {
		qty: formattedQty,
		numericQty: baseQty,
		qtyUnit: 'base',
		targetQuoteAmount: estimatedQuoteAmount,
		estimatedQuoteAmount,
		precision: effectivePrecision,
		referencePrice: validatedRefPrice,
	};
}

export function calculateFuturesCloseOrderSize(
	input: FuturesCloseOrderSizingInput,
): OrderSizingResult {
	if (input.closeSizingMode !== 'percentage') {
		throw new Error(`Unsupported close sizing mode '${String(input.closeSizingMode)}'`);
	}

	const closePercentage = validateBalancePercentage(input.closePercentage);
	const validatedRefPrice = parsePositiveFloat(input.referencePrice, 'referencePrice');

	const total = parseNonNegativePositionField(input.position.total, 'total');
	const available = parseNonNegativePositionField(input.position.available, 'available');
	const frozen = parseNonNegativePositionField(input.position.frozen, 'frozen');

	const requestedRaw = total > 0 ? computePercentageQuoteAmount(total, closePercentage) : 0;

	validateSellOrCloseAvailable({
		requestedAmount: requestedRaw,
		availableAmount: available,
		lockedAmount: frozen,
		assetLabel: `${input.position.symbol} (${input.position.posSide}) contracts`,
		actionLabel: 'close the position',
		sizingMode: input.closeSizingMode,
	});

	const cappedRaw = Math.min(requestedRaw, available);
	const { numericValue: baseQty, formattedValue: formattedQty, effectivePrecision } =
		floorInstrumentBaseQty(cappedRaw, 1, input.instrument);

	if (baseQty <= 0) {
		throw new Error(
			`Calculated close quantity rounded to 0 for ${input.position.symbol} (${input.position.posSide})`,
		);
	}

	const maxOrderQty = parseOptionalPositiveBound(input.instrument.maxOrderQty);
	const maxMarketOrderQty = parseOptionalPositiveBound(input.instrument.maxMarketOrderQty);
	const effectiveMaxQty =
		input.orderType === 'market' ? (maxMarketOrderQty ?? maxOrderQty) : maxOrderQty;

	if (effectiveMaxQty !== undefined && baseQty > effectiveMaxQty) {
		throw new Error(
			`Calculated close quantity ${formattedQty} ${input.instrument.baseCoin} exceeds maximum order quantity ${formatDecimalNumber(effectiveMaxQty)} ${input.instrument.baseCoin} for ${input.instrument.symbol}`,
		);
	}

	if (closePercentage < 100) {
		const minOrderQty = parseOptionalPositiveBound(input.instrument.minOrderQty);
		if (minOrderQty !== undefined && baseQty < minOrderQty) {
			throw new Error(
				`Calculated partial close quantity ${formattedQty} ${input.instrument.baseCoin} is below minimum order quantity ${formatDecimalNumber(minOrderQty)} ${input.instrument.baseCoin} for ${input.instrument.symbol}`,
			);
		}
	}

	const estimatedQuoteAmount = multiplyDecimals(baseQty, validatedRefPrice);

	return {
		qty: formattedQty,
		numericQty: baseQty,
		qtyUnit: 'base',
		targetQuoteAmount: estimatedQuoteAmount,
		estimatedQuoteAmount,
		precision: effectivePrecision,
		referencePrice: validatedRefPrice,
	};
}
