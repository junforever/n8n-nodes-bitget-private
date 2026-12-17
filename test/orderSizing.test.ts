// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { registerHooks } from 'node:module';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { describe, it } from 'node:test';

import type {
	BitgetInstrument,
	BitgetPositionItem,
} from '../nodes/BitgetPrivate/transport/bitgetPrivateApi.ts';
import type * as OrderSizingModule from '../nodes/BitgetPrivate/utils/orderSizing.ts';

// Allow Node's native TS runner to resolve extensionless relative TS imports inside nodes/.
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (
			(specifier.startsWith('./') || specifier.startsWith('../')) &&
			!/\.[a-z]+$/i.test(specifier)
		) {
			return nextResolve(`${specifier}.ts`, context);
		}
		return nextResolve(specifier, context);
	},
});

const {
	calculateFuturesCloseOrderSize,
	calculateFuturesOrderSize,
	calculateSpotOrderSize,
	calculateSpotSellOrderSize,
	computeTargetQuoteAmount,
} = (await import('../nodes/BitgetPrivate/utils/orderSizing.ts')) as typeof OrderSizingModule;

const spotBtcUsdt: BitgetInstrument = {
	symbol: 'BTCUSDT',
	category: 'SPOT',
	baseCoin: 'BTC',
	quoteCoin: 'USDT',
	status: 'online',
	minOrderQty: '0.0001',
	maxOrderQty: '50',
	minOrderAmount: '5',
	maxMarketOrderAmount: '500000',
	pricePrecision: '2',
	quantityPrecision: '6',
	quotePrecision: '2',
	quantityMultiplier: '0.0001',
};

const futuresBtcUsdt: BitgetInstrument = {
	symbol: 'BTCUSDT',
	category: 'USDT-FUTURES',
	baseCoin: 'BTC',
	quoteCoin: 'USDT',
	status: 'online',
	minOrderQty: '0.001',
	maxOrderQty: '100',
	maxMarketOrderQty: '50',
	minOrderAmount: '5',
	pricePrecision: '1',
	quantityPrecision: '3',
	quantityMultiplier: '0.001',
	minLeverage: '1',
	maxLeverage: '125',
};

describe('orderSizing utilities', () => {
	describe('computeTargetQuoteAmount', () => {
		it('computes value and percentage allocations and rejects balance overflow', () => {
			assert.equal(
				computeTargetQuoteAmount({
					sizingMode: 'value',
					availableBalance: 500,
					amountValue: '125.5',
					quoteCoin: 'USDT',
				}).targetQuoteAmount,
				125.5,
			);

			assert.equal(
				computeTargetQuoteAmount({
					sizingMode: 'percentage',
					availableBalance: 1000,
					balancePercentage: 29,
					quoteCoin: 'USDT',
				}).targetQuoteAmount,
				290,
			);

			assert.throws(
				() =>
					computeTargetQuoteAmount({
						sizingMode: 'value',
						availableBalance: 100,
						amountValue: 100.01,
						quoteCoin: 'USDT',
					}),
				/Insufficient USDT balance/,
			);
		});
	});

	describe('calculateSpotOrderSize', () => {
		it('sizes Spot Market Buy in quote currency floored to quotePrecision', () => {
			const result = calculateSpotOrderSize({
				instrument: spotBtcUsdt,
				orderType: 'market',
				sizingMode: 'value',
				availableBalance: 500,
				amountValue: 123.459,
			});

			assert.equal(result.qtyUnit, 'quote');
			assert.equal(result.qty, '123.45');
			assert.equal(result.numericQty, 123.45);
			assert.equal(result.precision, 2);
		});

		it('falls back to quotePrecision=2 when quotePrecision is omitted on Spot Market Buy', () => {
			const result = calculateSpotOrderSize({
				instrument: { ...spotBtcUsdt, quotePrecision: undefined },
				orderType: 'market',
				sizingMode: 'percentage',
				availableBalance: 100,
				balancePercentage: 33,
			});

			assert.equal(result.qtyUnit, 'quote');
			assert.equal(result.qty, '33');
			assert.equal(result.precision, 2);
		});

		it('sizes Spot Limit Buy in base currency floored to step/precision without float artifacts', () => {
			const result = calculateSpotOrderSize({
				instrument: spotBtcUsdt,
				orderType: 'limit',
				sizingMode: 'value',
				availableBalance: 1000,
				amountValue: 300,
				limitPrice: 100000,
			});

			assert.equal(result.qtyUnit, 'base');
			assert.equal(result.qty, '0.003');
			assert.equal(result.numericQty, 0.003);
			assert.equal(result.estimatedQuoteAmount, 300);
			assert.equal(result.referencePrice, 100000);
		});

		it('floors fractional Spot Limit Buy quantities cleanly and enforces min/max bounds', () => {
			// 100 / 90000 = 0.001111... -> floored to step 0.0001 = 0.0011
			const floored = calculateSpotOrderSize({
				instrument: spotBtcUsdt,
				orderType: 'limit',
				sizingMode: 'value',
				availableBalance: 500,
				amountValue: 100,
				limitPrice: 90000,
			});
			assert.equal(floored.qty, '0.0011');

			// Below minOrderAmount on Spot Market Buy
			assert.throws(
				() =>
					calculateSpotOrderSize({
						instrument: spotBtcUsdt,
						orderType: 'market',
						sizingMode: 'value',
						availableBalance: 100,
						amountValue: 4.99,
					}),
				/below minimum order amount/,
			);

			// Above maxMarketOrderAmount on Spot Market Buy
			assert.throws(
				() =>
					calculateSpotOrderSize({
						instrument: spotBtcUsdt,
						orderType: 'market',
						sizingMode: 'value',
						availableBalance: 1000000,
						amountValue: 600000,
					}),
				/exceeds maximum market order amount/,
			);

			// Below minOrderQty on Spot Limit Buy
			assert.throws(
				() =>
					calculateSpotOrderSize({
						instrument: spotBtcUsdt,
						orderType: 'limit',
						sizingMode: 'value',
						availableBalance: 100,
						amountValue: 5,
						limitPrice: 100000, // 5 / 100000 = 0.00005 < 0.0001 (rounds to 0 at step 0.0001)
					}),
				/rounded to 0|below minimum order quantity/,
			);

			// Above maxOrderQty on Spot Limit Buy
			assert.throws(
				() =>
					calculateSpotOrderSize({
						instrument: spotBtcUsdt,
						orderType: 'limit',
						sizingMode: 'value',
						availableBalance: 1000000,
						amountValue: 600000,
						limitPrice: 10000, // 60 > maxOrderQty 50
					}),
				/exceeds maximum order quantity/,
			);
		});
	});

	describe('calculateFuturesOrderSize', () => {
		it('computes margin * leverage / price in base coin for Isolated Futures Limit and Market', () => {
			// 100 USDT margin * 10x = 1000 USDT notional / 50000 = 0.02 BTC
			const limitSized = calculateFuturesOrderSize({
				instrument: futuresBtcUsdt,
				orderType: 'limit',
				sizingMode: 'value',
				availableBalance: 500,
				leverage: 10,
				amountValue: 100,
				limitPrice: 50000,
			});

			assert.equal(limitSized.qtyUnit, 'base');
			assert.equal(limitSized.qty, '0.02');
			assert.equal(limitSized.notionalQuote, 1000);
			assert.equal(limitSized.leverage, 10);
			assert.equal(limitSized.sizingBasis, 'margin');
			assert.equal(limitSized.referencePrice, 50000);

			// 20% of 500 USDT = 100 USDT margin * 5x = 500 USDT notional / 90000 = 0.005555... -> 0.005
			const marketSized = calculateFuturesOrderSize({
				instrument: futuresBtcUsdt,
				orderType: 'market',
				sizingMode: 'percentage',
				availableBalance: 500,
				balancePercentage: 20,
				leverage: '5',
				tickerLastPrice: '90000',
			});

			assert.equal(marketSized.qtyUnit, 'base');
			assert.equal(marketSized.qty, '0.005');
			assert.equal(marketSized.targetQuoteAmount, 100);
			assert.equal(marketSized.notionalQuote, 500);
			assert.equal(marketSized.estimatedQuoteAmount, 450);
			assert.equal(marketSized.referencePrice, 90000);
		});

		it('enforces Futures minOrderQty, maxOrderQty, maxMarketOrderQty, and minOrderAmount bounds', () => {
			// Below minOrderQty (1 * 2 / 5000 = 0.0004 -> rounds to 0 at step 0.001, or test 0.0005 with step 0.0001)
			assert.throws(
				() =>
					calculateFuturesOrderSize({
						instrument: {
							...futuresBtcUsdt,
							quantityMultiplier: '0.0001',
							quantityPrecision: '4',
							minOrderQty: '0.001',
						},
						orderType: 'limit',
						sizingMode: 'value',
						availableBalance: 100,
						leverage: 1,
						amountValue: 2,
						limitPrice: 4000, // 0.0005 < 0.001
					}),
				/below minimum order quantity/,
			);

			// Above maxMarketOrderQty (50) on market order while maxOrderQty is 100
			assert.throws(
				() =>
					calculateFuturesOrderSize({
						instrument: futuresBtcUsdt,
						orderType: 'market',
						sizingMode: 'value',
						availableBalance: 50000,
						leverage: 10,
						amountValue: 10000,
						tickerLastPrice: '1000', // 10000 * 10 / 1000 = 100 > maxMarketOrderQty 50
					}),
				/exceeds maximum order quantity/,
			);

			// Above maxOrderQty (100) on limit order
			assert.throws(
				() =>
					calculateFuturesOrderSize({
						instrument: futuresBtcUsdt,
						orderType: 'limit',
						sizingMode: 'value',
						availableBalance: 50000,
						leverage: 20,
						amountValue: 10000,
						limitPrice: '1000', // 10000 * 20 / 1000 = 200 > maxOrderQty 100
					}),
				/exceeds maximum order quantity/,
			);

			// Below minOrderAmount (5 USDT)
			assert.throws(
				() =>
					calculateFuturesOrderSize({
						instrument: { ...futuresBtcUsdt, minOrderQty: '0.0001' },
						orderType: 'limit',
						sizingMode: 'value',
						availableBalance: 100,
						leverage: 2,
						amountValue: 2,
						limitPrice: '1000', // 0.004 * 1000 = 4 < minOrderAmount 5
					}),
				/below minimum order amount/,
			);
		});
	});

	describe('calculateSpotSellOrderSize', () => {
		it('sizes Spot Market Sell and Limit Sell in base coin for fixed value and percentage modes', () => {
			// Spot Market Sell: fixed value 0.12349 BTC -> floored to step 0.0001 = '0.1234'
			const marketValue = calculateSpotSellOrderSize({
				instrument: spotBtcUsdt,
				orderType: 'market',
				sizingMode: 'value',
				amountValue: 0.12349,
				availableBalance: 0.5,
				lockedBalance: 0.1,
				referencePrice: 90000,
			});

			assert.equal(marketValue.qtyUnit, 'base');
			assert.equal(marketValue.qty, '0.1234');
			assert.equal(marketValue.numericQty, 0.1234);
			assert.equal(marketValue.estimatedQuoteAmount, 11106);

			// Spot Limit Sell: 50% of (0.4 available + 0.2 locked = 0.6 total) = 0.3 BTC (<= 0.4 available)
			const limitPct = calculateSpotSellOrderSize({
				instrument: spotBtcUsdt,
				orderType: 'limit',
				sizingMode: 'percentage',
				balancePercentage: 50,
				availableBalance: 0.4,
				lockedBalance: 0.2,
				referencePrice: 95000,
			});

			assert.equal(limitPct.qtyUnit, 'base');
			assert.equal(limitPct.qty, '0.3');
			assert.equal(limitPct.numericQty, 0.3);
			assert.equal(limitPct.estimatedQuoteAmount, 28500);
		});

		it('rejects Spot Sell when locked open orders block the requested base quantity', () => {
			// 100% of (0.4 available + 0.6 locked = 1.0 total) = 1.0 > 0.4 available
			assert.throws(
				() =>
					calculateSpotSellOrderSize({
						instrument: spotBtcUsdt,
						orderType: 'market',
						sizingMode: 'percentage',
						balancePercentage: 100,
						availableBalance: 0.4,
						lockedBalance: 0.6,
						referencePrice: 90000,
					}),
				/open orders are locking 0\.6 BTC/,
			);

			// Available = 0, locked = 0.25
			assert.throws(
				() =>
					calculateSpotSellOrderSize({
						instrument: spotBtcUsdt,
						orderType: 'limit',
						sizingMode: 'value',
						amountValue: 0.1,
						availableBalance: 0,
						lockedBalance: 0.25,
						referencePrice: 90000,
					}),
				/open orders are locking 0\.25 BTC/,
			);
		});

		it('enforces Spot Sell minOrderQty, maxOrderQty, maxMarketOrderQty, and minOrderAmount bounds', () => {
			// Below minOrderQty (0.0001)
			assert.throws(
				() =>
					calculateSpotSellOrderSize({
						instrument: { ...spotBtcUsdt, quantityMultiplier: '0.00001', quantityPrecision: '5' },
						orderType: 'limit',
						sizingMode: 'value',
						amountValue: 0.00005,
						availableBalance: 1,
						lockedBalance: 0,
						referencePrice: 100000,
					}),
				/below minimum order quantity/,
			);

			// Exceeds maxOrderQty (50)
			assert.throws(
				() =>
					calculateSpotSellOrderSize({
						instrument: spotBtcUsdt,
						orderType: 'limit',
						sizingMode: 'value',
						amountValue: 60,
						availableBalance: 100,
						lockedBalance: 0,
						referencePrice: 90000,
					}),
				/exceeds maximum order quantity/,
			);

			// Below minOrderAmount (5 USDT)
			assert.throws(
				() =>
					calculateSpotSellOrderSize({
						instrument: spotBtcUsdt,
						orderType: 'market',
						sizingMode: 'value',
						amountValue: 0.0001,
						availableBalance: 1,
						lockedBalance: 0,
						referencePrice: 10000, // 0.0001 * 10000 = 1 < 5
					}),
				/below minimum order amount/,
			);
		});
	});

	describe('calculateFuturesCloseOrderSize', () => {
		const basePosition: BitgetPositionItem = {
			category: 'USDT-FUTURES',
			symbol: 'BTCUSDT',
			marginCoin: 'USDT',
			holdMode: 'hedge_mode',
			posSide: 'long',
			marginMode: 'isolated',
			available: '0.155',
			frozen: '0',
			total: '0.155',
		};

		it('sizes 100% and partial percentage Futures closes with precision flooring', () => {
			// 100% of 0.1559 -> floored to 0.001 = '0.155'
			const fullClose = calculateFuturesCloseOrderSize({
				instrument: futuresBtcUsdt,
				position: { ...basePosition, total: '0.1559', available: '0.1559' },
				orderType: 'market',
				closeSizingMode: 'percentage',
				closePercentage: 100,
				referencePrice: 90000,
			});

			assert.equal(fullClose.qtyUnit, 'base');
			assert.equal(fullClose.qty, '0.155');
			assert.equal(fullClose.numericQty, 0.155);
			assert.equal(fullClose.estimatedQuoteAmount, 13950);

			// 50% of 0.155 = 0.0775 -> floored to step 0.001 = '0.077'
			const partialClose = calculateFuturesCloseOrderSize({
				instrument: futuresBtcUsdt,
				position: basePosition,
				orderType: 'limit',
				closeSizingMode: 'percentage',
				closePercentage: 50,
				referencePrice: 92000,
			});

			assert.equal(partialClose.qtyUnit, 'base');
			assert.equal(partialClose.qty, '0.077');
			assert.equal(partialClose.numericQty, 0.077);
		});

		it('rejects when frozen contracts in open orders block the requested close amount', () => {
			// total=0.2, available=0.1, frozen=0.1 -> 100% requests 0.2 > 0.1 available
			assert.throws(
				() =>
					calculateFuturesCloseOrderSize({
						instrument: futuresBtcUsdt,
						position: {
							...basePosition,
							total: '0.2',
							available: '0.1',
							frozen: '0.1',
						},
						orderType: 'market',
						closeSizingMode: 'percentage',
						closePercentage: 100,
						referencePrice: 90000,
					}),
				/open orders are locking 0\.1 BTCUSDT \(long\) contracts/,
			);
		});

		it('enforces minOrderQty for partial (<100%) close while allowing 100% residual close below minOrderQty', () => {
			// Residual 0.0005 < minOrderQty 0.001 with step 0.0001
			const residualInstrument: BitgetInstrument = {
				...futuresBtcUsdt,
				quantityMultiplier: '0.0001',
				quantityPrecision: '4',
				minOrderQty: '0.001',
			};
			const smallPosition: BitgetPositionItem = {
				...basePosition,
				total: '0.0008',
				available: '0.0008',
				frozen: '0',
			};

			// 100% residual close is allowed
			const fullResidual = calculateFuturesCloseOrderSize({
				instrument: residualInstrument,
				position: smallPosition,
				orderType: 'market',
				closeSizingMode: 'percentage',
				closePercentage: 100,
				referencePrice: 90000,
			});
			assert.equal(fullResidual.qty, '0.0008');

			// 50% partial close (0.0004 < minOrderQty 0.001) is rejected
			assert.throws(
				() =>
					calculateFuturesCloseOrderSize({
						instrument: residualInstrument,
						position: smallPosition,
						orderType: 'market',
						closeSizingMode: 'percentage',
						closePercentage: 50,
						referencePrice: 90000,
					}),
				/below minimum order quantity/,
			);
		});
	});
});
