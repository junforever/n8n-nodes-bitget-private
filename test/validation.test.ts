// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { describe, it } from 'node:test';

import {
	computePercentageQuoteAmount,
	divideAndFloorToStepAndPrecision,
	floorToPrecision,
	floorToStep,
	formatToPrecision,
	multiplyDecimals,
	validateAmountValue,
	validateAvailableBalance,
	validateBalancePercentage,
	validateLimitPrice,
	validateSellOrCloseAvailable,
	validateTpSlOptions,
	validateTpSlPair,
} from '../nodes/BitgetPrivate/utils/validation.ts';

describe('validation utilities', () => {
	describe('validateAmountValue', () => {
		it('accepts positive finite floats as numbers or numeric strings', () => {
			assert.equal(validateAmountValue(100), 100);
			assert.equal(validateAmountValue(0.000125), 0.000125);
			assert.equal(validateAmountValue('250.75'), 250.75);
			assert.equal(validateAmountValue('  42.5  '), 42.5);
		});

		it('rejects zero, negative, non-finite, empty, and non-numeric values', () => {
			for (const invalid of [0, -10, -0.001, Number.NaN, Number.POSITIVE_INFINITY, '', '   ', 'abc', null, undefined, true, {}]) {
				assert.throws(() => validateAmountValue(invalid), /Invalid amountValue/);
			}
		});
	});

	describe('validateBalancePercentage', () => {
		it('accepts positive integers between 1 and 100 inclusive', () => {
			assert.equal(validateBalancePercentage(1), 1);
			assert.equal(validateBalancePercentage(50), 50);
			assert.equal(validateBalancePercentage(100), 100);
			assert.equal(validateBalancePercentage('25'), 25);
		});

		it('rejects zero, negative values, decimals, values above 100, and non-numeric inputs', () => {
			for (const invalid of [0, -1, 101, 12.5, '12.5', '0', '101', '', '   ', Number.NaN, null, undefined, false, {}]) {
				assert.throws(() => validateBalancePercentage(invalid), /Invalid balancePercentage/);
			}
		});
	});

	describe('validateLimitPrice', () => {
		it('returns undefined for market orders and positive float for limit orders', () => {
			assert.equal(validateLimitPrice(undefined, 'market'), undefined);
			assert.equal(validateLimitPrice('', 'market'), undefined);
			assert.equal(validateLimitPrice('90500.25', 'limit'), 90500.25);
			assert.equal(validateLimitPrice(85000, 'limit'), 85000);
		});

		it('rejects missing or non-positive limitPrice for limit orders', () => {
			for (const invalid of [0, -100, '', '   ', Number.NaN, undefined]) {
				assert.throws(() => validateLimitPrice(invalid, 'limit'), /Invalid limitPrice/);
			}
		});
	});

	describe('validateAvailableBalance', () => {
		it('passes when required quote amount is less than or equal to available balance', () => {
			assert.doesNotThrow(() => validateAvailableBalance(100, 100, 'USDT'));
			assert.doesNotThrow(() => validateAvailableBalance(99.99, 100, 'USDT'));
		});

		it('rejects balance overflow and zero/negative available balance with descriptive errors', () => {
			assert.throws(
				() => validateAvailableBalance(150, 100, 'USDT'),
				/Insufficient USDT balance: requested 150 USDT, available 100 USDT/,
			);
			assert.throws(
				() => validateAvailableBalance(10, 0, 'USDC'),
				/Insufficient USDC balance: requested 10 USDC, available 0 USDC/,
			);
			assert.throws(
				() => validateAvailableBalance(0, 100, 'USDT'),
				/Invalid required quote amount/,
			);
		});
	});

	describe('TP/SL pair validation', () => {
		it('returns empty when TP and SL fields are omitted or zero/blank', () => {
			assert.equal(validateTpSlPair(undefined, undefined, 'Take Profit'), undefined);
			assert.equal(validateTpSlPair('', '', 'Stop Loss'), undefined);
			assert.equal(validateTpSlPair(0, '0', 'Take Profit'), undefined);
			assert.deepEqual(validateTpSlOptions({}), {});
		});

		it('requires both trigger price and limit price when either side is set', () => {
			assert.throws(
				() => validateTpSlPair('98000', '', 'Take Profit'),
				/Take Profit requires both Trigger Price and Limit Price/,
			);
			assert.throws(
				() => validateTpSlPair(undefined, 97900, 'Take Profit'),
				/Take Profit requires both Trigger Price and Limit Price/,
			);
			assert.throws(
				() => validateTpSlPair('85000', 0, 'Stop Loss'),
				/Stop Loss requires both Trigger Price and Limit Price/,
			);
			assert.throws(
				() =>
					validateTpSlOptions({
						stopLossLimitPrice: '84900',
					}),
				/Stop Loss requires both Trigger Price and Limit Price/,
			);
		});

		it('rejects negative or malformed TP/SL prices even when paired', () => {
			assert.throws(
				() => validateTpSlPair('-98000', '97900', 'Take Profit'),
				/Invalid Take Profit Trigger Price/,
			);
			assert.throws(
				() => validateTpSlPair('85000', 'not-a-number', 'Stop Loss'),
				/Invalid Stop Loss Limit Price/,
			);
		});

		it('returns parsed TP and SL pairs when both trigger and limit prices are positive', () => {
			assert.deepEqual(
				validateTpSlOptions({
					takeProfitTriggerPrice: '98000',
					takeProfitLimitPrice: 97950.5,
					stopLossTriggerPrice: '85000',
					stopLossLimitPrice: '84900.25',
				}),
				{
					takeProfit: {
						triggerPrice: 98000,
						limitPrice: 97950.5,
					},
					stopLoss: {
						triggerPrice: 85000,
						limitPrice: 84900.25,
					},
				},
			);
		});
	});

	describe('decimal-safe rounding helpers', () => {
		it('avoids IEEE-754 float artifacts in floorToStep, floorToPrecision, and arithmetic', () => {
			assert.equal(multiplyDecimals(0.1, 3), 0.3);
			assert.equal(multiplyDecimals(1000, 0.29), 290);
			assert.equal(computePercentageQuoteAmount(1000, 29), 290);
			assert.equal(floorToStep(0.30000000000000004, 0.1), 0.3);
			assert.equal(floorToStep(1.2999, 0.05), 1.25);
			assert.equal(floorToPrecision(0.2999999999999999, 2), 0.29);
			assert.equal(floorToPrecision(0.1 * 3, 2), 0.3);
			assert.equal(formatToPrecision(12.3499, 2), '12.34');
			assert.equal(formatToPrecision(12.3, 4), '12.3');

			const divided = divideAndFloorToStepAndPrecision(100, 300, 0.001, 4);
			assert.equal(divided.formattedValue, '0.333');
			assert.equal(divided.numericValue, 0.333);
		});
	});

	describe('validateSellOrCloseAvailable', () => {
		it('passes when requested amount is within available amount', () => {
			assert.doesNotThrow(() =>
				validateSellOrCloseAvailable({
					requestedAmount: 0.5,
					availableAmount: 1.0,
					lockedAmount: 0.25,
					assetLabel: 'BTC',
					actionLabel: 'sell',
					sizingMode: 'value',
				}),
			);
			assert.doesNotThrow(() =>
				validateSellOrCloseAvailable({
					requestedAmount: 1.0,
					availableAmount: 1.0,
					lockedAmount: 0,
					assetLabel: 'ETH',
					actionLabel: 'sell',
					sizingMode: 'percentage',
				}),
			);
		});

		it('rejects when available is 0 and open orders lock the balance/contracts', () => {
			assert.throws(
				() =>
					validateSellOrCloseAvailable({
						requestedAmount: 0.5,
						availableAmount: 0,
						lockedAmount: 0.5,
						assetLabel: 'BTC',
						actionLabel: 'sell',
						sizingMode: 'percentage',
					}),
				/Cannot sell: open orders are locking 0\.5 BTC \(available: 0 BTC\)\. Cancel or manage your open orders first\./,
			);
		});

		it('rejects when available is 0 and nothing is locked', () => {
			assert.throws(
				() =>
					validateSellOrCloseAvailable({
						requestedAmount: 1,
						availableAmount: 0,
						lockedAmount: 0,
						assetLabel: 'SOL',
						actionLabel: 'sell',
						sizingMode: 'value',
					}),
				/Cannot sell: no available SOL balance or position exists/,
			);
		});

		it('rejects when requested exceeds available because open orders are locking funds/contracts', () => {
			assert.throws(
				() =>
					validateSellOrCloseAvailable({
						requestedAmount: 0.8,
						availableAmount: 0.5,
						lockedAmount: 0.5,
						assetLabel: 'BTCUSDT (long) contracts',
						actionLabel: 'close the position',
						sizingMode: 'percentage',
					}),
				/Cannot close the position: requested 0\.8 BTCUSDT \(long\) contracts \(percentage\) exceeds available 0\.5 BTCUSDT \(long\) contracts because open orders are locking 0\.5 BTCUSDT \(long\) contracts\. Cancel or manage your open orders first\./,
			);
		});

		it('rejects when requested exceeds available with zero locked balance', () => {
			assert.throws(
				() =>
					validateSellOrCloseAvailable({
						requestedAmount: 2.5,
						availableAmount: 2.0,
						lockedAmount: 0,
						assetLabel: 'ETH',
						actionLabel: 'sell',
						sizingMode: 'value',
					}),
				/Cannot sell: requested 2\.5 ETH \(value\) exceeds available 2 ETH\./,
			);
		});
	});
});
