// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { registerHooks } from 'node:module';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { describe, it } from 'node:test';

import type * as OrderPayloadModule from '../nodes/BitgetPrivate/utils/orderPayload.ts';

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
	buildFuturesClosePositionPayload,
	buildFuturesIsolatedOrderPayload,
	buildSpotBuyOrderPayload,
	buildSpotSellOrderPayload,
} = (await import('../nodes/BitgetPrivate/utils/orderPayload.ts')) as typeof OrderPayloadModule;

describe('orderPayload builders', () => {
	describe('buildSpotBuyOrderPayload', () => {
		it('builds a Spot Limit Buy payload with category SPOT, timeInForce gtc, and Limit TP/SL fields', () => {
			const payload = buildSpotBuyOrderPayload({
				symbol: 'BTCUSDT',
				orderType: 'limit',
				qty: '0.0025',
				limitPrice: 88000.456,
				pricePrecision: 2,
				takeProfitTriggerPrice: '98000.129',
				takeProfitLimitPrice: '97900.555',
				stopLossTriggerPrice: '84000.119',
				stopLossLimitPrice: '83900.009',
			});

			assert.deepEqual(payload, {
				category: 'SPOT',
				symbol: 'BTCUSDT',
				side: 'buy',
				orderType: 'limit',
				qty: '0.0025',
				price: '88000.45',
				timeInForce: 'gtc',
				takeProfit: '98000.12',
				tpTriggerBy: 'market',
				tpOrderType: 'limit',
				tpLimitPrice: '97900.55',
				stopLoss: '84000.11',
				slTriggerBy: 'market',
				slOrderType: 'limit',
				slLimitPrice: '83900',
			});
		});

		it('builds a Spot Market Buy payload without price or timeInForce', () => {
			const payload = buildSpotBuyOrderPayload({
				symbol: 'ETHUSDT',
				orderType: 'market',
				qty: '150.5',
			});

			assert.deepEqual(payload, {
				category: 'SPOT',
				symbol: 'ETHUSDT',
				side: 'buy',
				orderType: 'market',
				qty: '150.5',
			});
			assert.equal('price' in payload, false);
			assert.equal('timeInForce' in payload, false);
		});

		it('rejects unpaired TP/SL fields on Spot payloads', () => {
			assert.throws(
				() =>
					buildSpotBuyOrderPayload({
						symbol: 'BTCUSDT',
						orderType: 'market',
						qty: '100',
						takeProfitTriggerPrice: '95000',
					}),
				/Take Profit requires both Trigger Price and Limit Price/,
			);
		});
	});

	describe('buildFuturesIsolatedOrderPayload', () => {
		it('builds Futures Isolated payload for hedge_mode with posSide, gtc, and mark-triggered Limit TP/SL', () => {
			const longHedge = buildFuturesIsolatedOrderPayload({
				category: 'USDT-FUTURES',
				symbol: 'BTCUSDT',
				direction: 'long',
				orderType: 'limit',
				qty: '0.05',
				holdMode: 'hedge_mode',
				limitPrice: '90000.75',
				pricePrecision: 1,
				takeProfitTriggerPrice: '99000.89',
				takeProfitLimitPrice: '98950.19',
				stopLossTriggerPrice: '86000.49',
				stopLossLimitPrice: '85950.29',
			});

			assert.deepEqual(longHedge, {
				category: 'USDT-FUTURES',
				symbol: 'BTCUSDT',
				side: 'buy',
				orderType: 'limit',
				marginMode: 'isolated',
				qty: '0.05',
				posSide: 'long',
				price: '90000.7',
				timeInForce: 'gtc',
				takeProfit: '99000.8',
				tpTriggerBy: 'mark',
				tpOrderType: 'limit',
				tpLimitPrice: '98950.1',
				stopLoss: '86000.4',
				slTriggerBy: 'mark',
				slOrderType: 'limit',
				slLimitPrice: '85950.2',
			});

			const shortHedge = buildFuturesIsolatedOrderPayload({
				category: 'USDC-FUTURES',
				symbol: 'ETHUSDC',
				direction: 'short',
				orderType: 'market',
				qty: '0.5',
				holdMode: 'hedge_mode',
			});

			assert.deepEqual(shortHedge, {
				category: 'USDC-FUTURES',
				symbol: 'ETHUSDC',
				side: 'sell',
				orderType: 'market',
				marginMode: 'isolated',
				qty: '0.5',
				posSide: 'short',
			});
		});

		it('omits posSide in one_way_mode while keeping marginMode isolated', () => {
			const oneWayShort = buildFuturesIsolatedOrderPayload({
				category: 'USDT-FUTURES',
				symbol: 'SOLUSDT',
				direction: 'short',
				orderType: 'market',
				qty: '2',
				holdMode: 'one_way_mode',
			});

			assert.deepEqual(oneWayShort, {
				category: 'USDT-FUTURES',
				symbol: 'SOLUSDT',
				side: 'sell',
				orderType: 'market',
				marginMode: 'isolated',
				qty: '2',
			});
			assert.equal('posSide' in oneWayShort, false);
		});

		it('rejects non-futures category and invalid direction', () => {
			assert.throws(
				() =>
					buildFuturesIsolatedOrderPayload({
						category: 'SPOT' as 'USDT-FUTURES',
						symbol: 'BTCUSDT',
						direction: 'long',
						orderType: 'market',
						qty: '0.01',
					}),
				/Invalid Futures category/,
			);
			assert.throws(
				() =>
					buildFuturesIsolatedOrderPayload({
						category: 'USDT-FUTURES',
						symbol: 'BTCUSDT',
						direction: 'flat' as 'long',
						orderType: 'market',
						qty: '0.01',
					}),
				/Invalid position direction/,
			);
		});
	});

	describe('buildSpotSellOrderPayload', () => {
		it('builds a Spot Limit Sell payload with category SPOT, side sell, and timeInForce gtc', () => {
			const payload = buildSpotSellOrderPayload({
				symbol: 'BTCUSDT',
				orderType: 'limit',
				qty: '0.25',
				limitPrice: 94500.789,
				pricePrecision: 2,
			});

			assert.deepEqual(payload, {
				category: 'SPOT',
				symbol: 'BTCUSDT',
				side: 'sell',
				orderType: 'limit',
				qty: '0.25',
				price: '94500.78',
				timeInForce: 'gtc',
			});
		});

		it('builds a Spot Market Sell payload without price or timeInForce', () => {
			const payload = buildSpotSellOrderPayload({
				symbol: 'SOLUSDC',
				orderType: 'market',
				qty: '12.5',
			});

			assert.deepEqual(payload, {
				category: 'SPOT',
				symbol: 'SOLUSDC',
				side: 'sell',
				orderType: 'market',
				qty: '12.5',
			});
			assert.equal('price' in payload, false);
			assert.equal('timeInForce' in payload, false);
		});
	});

	describe('buildFuturesClosePositionPayload', () => {
		it('builds hedge_mode close payload with posSide and without reduceOnly', () => {
			const closeLong = buildFuturesClosePositionPayload({
				category: 'USDT-FUTURES',
				symbol: 'BTCUSDT',
				direction: 'long',
				orderType: 'limit',
				qty: '0.1',
				holdMode: 'hedge_mode',
				limitPrice: '96000.45',
				pricePrecision: 1,
			});

			assert.deepEqual(closeLong, {
				category: 'USDT-FUTURES',
				symbol: 'BTCUSDT',
				side: 'sell',
				orderType: 'limit',
				marginMode: 'isolated',
				qty: '0.1',
				posSide: 'long',
				price: '96000.4',
				timeInForce: 'gtc',
			});
			assert.equal('reduceOnly' in closeLong, false);

			const closeShort = buildFuturesClosePositionPayload({
				category: 'USDC-FUTURES',
				symbol: 'ETHUSDC',
				direction: 'short',
				orderType: 'market',
				qty: '1.5',
				holdMode: 'hedge_mode',
			});

			assert.deepEqual(closeShort, {
				category: 'USDC-FUTURES',
				symbol: 'ETHUSDC',
				side: 'buy',
				orderType: 'market',
				marginMode: 'isolated',
				qty: '1.5',
				posSide: 'short',
			});
			assert.equal('reduceOnly' in closeShort, false);
		});

		it('builds one_way_mode close payload with reduceOnly: "yes" and without posSide', () => {
			const closeOneWayLong = buildFuturesClosePositionPayload({
				category: 'USDT-FUTURES',
				symbol: 'BTCUSDT',
				direction: 'long',
				orderType: 'market',
				qty: '0.05',
				holdMode: 'one_way_mode',
			});

			assert.deepEqual(closeOneWayLong, {
				category: 'USDT-FUTURES',
				symbol: 'BTCUSDT',
				side: 'sell',
				orderType: 'market',
				marginMode: 'isolated',
				qty: '0.05',
				reduceOnly: 'yes',
			});
			assert.equal('posSide' in closeOneWayLong, false);

			const closeOneWayShort = buildFuturesClosePositionPayload({
				category: 'USDT-FUTURES',
				symbol: 'ETHUSDT',
				direction: 'short',
				orderType: 'limit',
				qty: '2',
				holdMode: 'one_way_mode',
				limitPrice: 2800,
			});

			assert.deepEqual(closeOneWayShort, {
				category: 'USDT-FUTURES',
				symbol: 'ETHUSDT',
				side: 'buy',
				orderType: 'limit',
				marginMode: 'isolated',
				qty: '2',
				reduceOnly: 'yes',
				price: '2800',
				timeInForce: 'gtc',
			});
			assert.equal('posSide' in closeOneWayShort, false);
		});
	});
});
