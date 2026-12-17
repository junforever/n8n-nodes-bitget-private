import type { CloseSizingMode, OrderType, SizingMode } from '../config/markets';

export interface TpSlPair {
	triggerPrice: number;
	limitPrice: number;
}

export interface TpSlInput {
	takeProfitTriggerPrice?: number | string | null;
	takeProfitLimitPrice?: number | string | null;
	stopLossTriggerPrice?: number | string | null;
	stopLossLimitPrice?: number | string | null;
}

export interface ValidatedTpSl {
	takeProfit?: TpSlPair;
	stopLoss?: TpSlPair;
}

interface ScaledDecimal {
	sign: 1 | -1;
	coeff: bigint;
	scale: number;
}

const BIGINT_ZERO = BigInt(0);
const BIGINT_ONE = BigInt(1);
const BIGINT_TEN = BigInt(10);
const DEFAULT_DIVISION_PRECISION = 8;

function pow10(exp: number): bigint {
	let result = BIGINT_ONE;
	for (let i = 0; i < exp; i++) {
		result *= BIGINT_TEN;
	}
	return result;
}

function parseDecimalToScaled(value: number | string): ScaledDecimal {
	if (typeof value === 'number') {
		if (!Number.isFinite(value)) {
			throw new Error(`Expected a finite number, received '${String(value)}'`);
		}
		if (value === 0) {
			return { sign: 1, coeff: BIGINT_ZERO, scale: 0 };
		}
	}

	const raw = String(value).trim();
	const match = /^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(raw);
	if (!match) {
		throw new Error(`Invalid numeric representation: '${raw}'`);
	}

	const sign: 1 | -1 = match[1] === '-' ? -1 : 1;
	const intPart = match[2] ?? '';
	const fracPart = match[3] ?? match[4] ?? '';
	const exponent = match[5] !== undefined ? Number.parseInt(match[5], 10) : 0;

	const combinedDigits = `${intPart}${fracPart}`.replace(/^0+/, '') || '0';
	if (combinedDigits === '0') {
		return { sign: 1, coeff: BIGINT_ZERO, scale: 0 };
	}

	let coeff = BigInt(combinedDigits);
	let scale = fracPart.length - exponent;

	if (scale < 0) {
		coeff *= pow10(-scale);
		scale = 0;
	}

	return { sign, coeff, scale };
}

function formatScaledDecimal(
	sign: 1 | -1,
	coeff: bigint,
	scale: number,
	trimTrailingZeros: boolean,
): string {
	if (coeff === BIGINT_ZERO) {
		return '0';
	}

	const digits = coeff.toString();
	let formatted: string;

	if (scale <= 0) {
		formatted = `${digits}${'0'.repeat(-scale)}`;
	} else if (digits.length <= scale) {
		formatted = `0.${'0'.repeat(scale - digits.length)}${digits}`;
	} else {
		const splitIndex = digits.length - scale;
		formatted = `${digits.slice(0, splitIndex)}.${digits.slice(splitIndex)}`;
	}

	if (trimTrailingZeros && formatted.includes('.')) {
		formatted = formatted.replace(/\.?0+$/, '');
	}

	return sign < 0 ? `-${formatted}` : formatted;
}

function floorScaledToPrecision(scaled: ScaledDecimal, precision: number): ScaledDecimal {
	if (scaled.coeff === BIGINT_ZERO) {
		return { sign: 1, coeff: BIGINT_ZERO, scale: 0 };
	}

	if (scaled.scale <= precision) {
		return scaled;
	}

	const divisor = pow10(scaled.scale - precision);
	let floored = scaled.coeff / divisor;
	if (scaled.sign < 0 && scaled.coeff % divisor !== BIGINT_ZERO) {
		floored += BIGINT_ONE;
	}

	if (floored === BIGINT_ZERO) {
		return { sign: 1, coeff: BIGINT_ZERO, scale: 0 };
	}

	return { sign: scaled.sign, coeff: floored, scale: precision };
}

export function formatDecimalNumber(value: number): string {
	const scaled = parseDecimalToScaled(value);
	return formatScaledDecimal(scaled.sign, scaled.coeff, scaled.scale, true);
}

export function floorToStep(value: number, step: number): number {
	if (!Number.isFinite(value)) {
		throw new Error(`Invalid value for floorToStep: '${String(value)}'`);
	}
	if (!Number.isFinite(step) || step <= 0) {
		throw new Error(`Invalid step for floorToStep: '${String(step)}'`);
	}

	const v = parseDecimalToScaled(value);
	const s = parseDecimalToScaled(step);
	const commonScale = Math.max(v.scale, s.scale);

	const vAligned = v.coeff * pow10(commonScale - v.scale) * BigInt(v.sign);
	const sAligned = s.coeff * pow10(commonScale - s.scale);

	let units = vAligned / sAligned;
	if (vAligned < BIGINT_ZERO && vAligned % sAligned !== BIGINT_ZERO) {
		units -= BIGINT_ONE;
	}

	if (units === BIGINT_ZERO) {
		return 0;
	}

	const absResultCoeff = (units < BIGINT_ZERO ? -units : units) * s.coeff;
	const resultSign: 1 | -1 = units < BIGINT_ZERO ? -1 : 1;
	return Number(formatScaledDecimal(resultSign, absResultCoeff, s.scale, true));
}

export function formatToPrecision(value: number, precision: number): string {
	if (!Number.isFinite(value)) {
		throw new Error(`Invalid value for formatToPrecision: '${String(value)}'`);
	}
	if (!Number.isInteger(precision) || precision < 0) {
		throw new Error(`Invalid precision for formatToPrecision: '${String(precision)}'`);
	}

	const scaled = parseDecimalToScaled(value);
	const floored = floorScaledToPrecision(scaled, precision);
	return formatScaledDecimal(floored.sign, floored.coeff, floored.scale, true);
}

export function floorToPrecision(value: number, precision: number): number {
	return Number(formatToPrecision(value, precision));
}

export function multiplyDecimals(a: number, b: number): number {
	const left = parseDecimalToScaled(a);
	const right = parseDecimalToScaled(b);

	if (left.coeff === BIGINT_ZERO || right.coeff === BIGINT_ZERO) {
		return 0;
	}

	const sign: 1 | -1 = left.sign * right.sign < 0 ? -1 : 1;
	const coeff = left.coeff * right.coeff;
	const scale = left.scale + right.scale;

	return Number(formatScaledDecimal(sign, coeff, scale, true));
}

export function addDecimals(a: number, b: number): number {
	const left = parseDecimalToScaled(a);
	const right = parseDecimalToScaled(b);
	const commonScale = Math.max(left.scale, right.scale);

	const leftAligned = left.coeff * pow10(commonScale - left.scale) * BigInt(left.sign);
	const rightAligned = right.coeff * pow10(commonScale - right.scale) * BigInt(right.sign);
	const sum = leftAligned + rightAligned;

	if (sum === BIGINT_ZERO) {
		return 0;
	}

	const sign: 1 | -1 = sum < BIGINT_ZERO ? -1 : 1;
	const absCoeff = sum < BIGINT_ZERO ? -sum : sum;
	return Number(formatScaledDecimal(sign, absCoeff, commonScale, true));
}

export function computePercentageQuoteAmount(
	availableBalance: number,
	balancePercentage: number,
): number {
	const balance = parseDecimalToScaled(availableBalance);
	const percentage = parseDecimalToScaled(balancePercentage);

	if (balance.coeff === BIGINT_ZERO || percentage.coeff === BIGINT_ZERO) {
		return 0;
	}

	const coeff = balance.coeff * percentage.coeff;
	const scale = balance.scale + percentage.scale + 2;
	return Number(formatScaledDecimal(1, coeff, scale, true));
}

export function divideAndFloorToStepAndPrecision(
	numerator: number,
	denominator: number,
	step?: number,
	precision?: number,
): { numericValue: number; formattedValue: string } {
	if (!Number.isFinite(numerator) || numerator < 0) {
		throw new Error(`Invalid numerator for division: '${String(numerator)}'`);
	}
	if (!Number.isFinite(denominator) || denominator <= 0) {
		throw new Error(`Invalid denominator for division: '${String(denominator)}'`);
	}
	if (step !== undefined && (!Number.isFinite(step) || step <= 0)) {
		throw new Error(`Invalid step for division: '${String(step)}'`);
	}
	if (precision !== undefined && (!Number.isInteger(precision) || precision < 0)) {
		throw new Error(`Invalid precision for division: '${String(precision)}'`);
	}

	const n = parseDecimalToScaled(numerator);
	const d = parseDecimalToScaled(denominator);

	if (n.coeff === BIGINT_ZERO) {
		return { numericValue: 0, formattedValue: '0' };
	}

	let resultScaled: ScaledDecimal;

	if (step !== undefined) {
		const s = parseDecimalToScaled(step);
		const top = n.coeff * pow10(d.scale + s.scale);
		const bottom = d.coeff * s.coeff * pow10(n.scale);
		const units = top / bottom;

		resultScaled = {
			sign: 1,
			coeff: units * s.coeff,
			scale: s.scale,
		};

		if (precision !== undefined) {
			resultScaled = floorScaledToPrecision(resultScaled, precision);
		}
	} else {
		const effectivePrecision = precision ?? DEFAULT_DIVISION_PRECISION;
		const top = n.coeff * pow10(d.scale + effectivePrecision);
		const bottom = d.coeff * pow10(n.scale);
		const coeff = top / bottom;

		resultScaled = {
			sign: 1,
			coeff,
			scale: effectivePrecision,
		};
	}

	const formattedValue = formatScaledDecimal(
		resultScaled.sign,
		resultScaled.coeff,
		resultScaled.scale,
		true,
	);

	return {
		numericValue: Number(formattedValue),
		formattedValue,
	};
}

export function parsePositiveFloat(value: unknown, fieldName: string): number {
	if (typeof value === 'boolean' || (typeof value === 'object' && value !== null)) {
		throw new Error(
			`Invalid ${fieldName}: expected a positive finite number greater than 0, received '${String(value)}'`,
		);
	}

	if (typeof value === 'string') {
		if (value.trim() === '') {
			throw new Error(`Invalid ${fieldName}: expected a positive finite number greater than 0`);
		}
	} else if (typeof value !== 'number') {
		throw new Error(
			`Invalid ${fieldName}: expected a positive finite number greater than 0, received '${String(value)}'`,
		);
	}

	const parsed = typeof value === 'number' ? value : Number(value.trim());
	if (!Number.isFinite(parsed) || parsed <= 0) {
		throw new Error(
			`Invalid ${fieldName}: must be a positive finite number greater than 0, received '${String(value)}'`,
		);
	}

	return parsed;
}

export function validateAmountValue(value: unknown): number {
	return parsePositiveFloat(value, 'amountValue');
}

export function validateBalancePercentage(value: unknown): number {
	if (typeof value === 'boolean' || (typeof value === 'object' && value !== null)) {
		throw new Error(
			`Invalid balancePercentage: must be an integer between 1 and 100, received '${String(value)}'`,
		);
	}

	if (typeof value === 'string') {
		if (value.trim() === '') {
			throw new Error('Invalid balancePercentage: must be an integer between 1 and 100');
		}
	} else if (typeof value !== 'number') {
		throw new Error(
			`Invalid balancePercentage: must be an integer between 1 and 100, received '${String(value)}'`,
		);
	}

	const parsed = typeof value === 'number' ? value : Number(value.trim());
	if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
		throw new Error(
			`Invalid balancePercentage: must be an integer between 1 and 100, received '${String(value)}'`,
		);
	}

	return parsed;
}

export function validateLimitPrice(limitPrice: unknown, orderType: OrderType): number | undefined {
	if (orderType === 'market') {
		return undefined;
	}

	if (orderType === 'limit') {
		return parsePositiveFloat(limitPrice, 'limitPrice');
	}

	throw new Error(`Unsupported order type '${String(orderType)}'`);
}

export function validateAvailableBalance(
	requiredQuote: number,
	availableBalance: number,
	quoteCoin?: string,
): void {
	if (!Number.isFinite(requiredQuote) || requiredQuote <= 0) {
		throw new Error(
			`Invalid required quote amount: must be greater than 0, received '${String(requiredQuote)}'`,
		);
	}

	const coinSuffix = quoteCoin ? ` ${quoteCoin}` : '';
	if (!Number.isFinite(availableBalance) || availableBalance <= 0) {
		throw new Error(
			`Insufficient${coinSuffix} balance: requested ${formatDecimalNumber(requiredQuote)}${coinSuffix}, available ${Number.isFinite(availableBalance) ? formatDecimalNumber(availableBalance) : String(availableBalance)}${coinSuffix}`,
		);
	}

	if (requiredQuote > availableBalance) {
		throw new Error(
			`Insufficient${coinSuffix} balance: requested ${formatDecimalNumber(requiredQuote)}${coinSuffix}, available ${formatDecimalNumber(availableBalance)}${coinSuffix}`,
		);
	}
}

function isUnsetOptionalPrice(value: unknown): boolean {
	if (value === undefined || value === null || value === 0) {
		return true;
	}
	if (typeof value === 'string') {
		const trimmed = value.trim();
		return trimmed === '' || Number(trimmed) === 0;
	}
	return false;
}

export function validateTpSlPair(
	triggerPrice: unknown,
	limitPrice: unknown,
	label: 'Take Profit' | 'Stop Loss',
): TpSlPair | undefined {
	const triggerUnset = isUnsetOptionalPrice(triggerPrice);
	const limitUnset = isUnsetOptionalPrice(limitPrice);

	if (triggerUnset && limitUnset) {
		return undefined;
	}

	if (triggerUnset || limitUnset) {
		throw new Error(
			`${label} requires both Trigger Price and Limit Price to be provided and greater than 0`,
		);
	}

	const parsedTrigger = parsePositiveFloat(triggerPrice, `${label} Trigger Price`);
	const parsedLimit = parsePositiveFloat(limitPrice, `${label} Limit Price`);

	return {
		triggerPrice: parsedTrigger,
		limitPrice: parsedLimit,
	};
}

export function validateTpSlOptions(input: TpSlInput): ValidatedTpSl {
	const takeProfit = validateTpSlPair(
		input.takeProfitTriggerPrice,
		input.takeProfitLimitPrice,
		'Take Profit',
	);
	const stopLoss = validateTpSlPair(
		input.stopLossTriggerPrice,
		input.stopLossLimitPrice,
		'Stop Loss',
	);

	return {
		...(takeProfit ? { takeProfit } : {}),
		...(stopLoss ? { stopLoss } : {}),
	};
}

export interface ValidateSellOrCloseAvailableInput {
	requestedAmount: number;
	availableAmount: number;
	lockedAmount: number;
	assetLabel: string;
	actionLabel: string;
	sizingMode: SizingMode | CloseSizingMode;
}

export function validateSellOrCloseAvailable(params: ValidateSellOrCloseAvailableInput): void {
	const { requestedAmount, availableAmount, lockedAmount, assetLabel, actionLabel, sizingMode } =
		params;

	if (!Number.isFinite(availableAmount) || availableAmount < 0) {
		throw new Error(
			`Invalid available amount for ${assetLabel}: '${String(availableAmount)}'`,
		);
	}

	if (!Number.isFinite(lockedAmount) || lockedAmount < 0) {
		throw new Error(`Invalid locked amount for ${assetLabel}: '${String(lockedAmount)}'`);
	}

	if (availableAmount <= 0 && lockedAmount > 0) {
		throw new Error(
			`Cannot ${actionLabel}: open orders are locking ${formatDecimalNumber(lockedAmount)} ${assetLabel} (available: 0 ${assetLabel}). Cancel or manage your open orders first.`,
		);
	}

	if (availableAmount <= 0) {
		throw new Error(
			`Cannot ${actionLabel}: no available ${assetLabel} balance or position exists (available: ${formatDecimalNumber(availableAmount)} ${assetLabel}).`,
		);
	}

	if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
		throw new Error(
			`Invalid requested amount to ${actionLabel}: must be greater than 0, received '${String(requestedAmount)}'`,
		);
	}

	if (requestedAmount > availableAmount && lockedAmount > 0) {
		throw new Error(
			`Cannot ${actionLabel}: requested ${formatDecimalNumber(requestedAmount)} ${assetLabel} (${sizingMode}) exceeds available ${formatDecimalNumber(availableAmount)} ${assetLabel} because open orders are locking ${formatDecimalNumber(lockedAmount)} ${assetLabel}. Cancel or manage your open orders first.`,
		);
	}

	if (requestedAmount > availableAmount) {
		throw new Error(
			`Cannot ${actionLabel}: requested ${formatDecimalNumber(requestedAmount)} ${assetLabel} (${sizingMode}) exceeds available ${formatDecimalNumber(availableAmount)} ${assetLabel}.`,
		);
	}
}
