import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import {
	fetchInstrument,
	getAvailableQuoteBalance,
	placeOrder,
	type BitgetPlaceOrderRequest,
} from '../../transport/bitgetPrivateApi';
import { buildSpotBuyOrderPayload } from '../../utils/orderPayload';
import { calculateSpotOrderSize, type OrderSizingResult } from '../../utils/orderSizing';
import {
	createOrderAssetFields,
	createOrderExecutionAndSizingFields,
	createTpSlFields,
	parseInstrumentPricePrecision,
	readCommonOrderParams,
} from '../shared/orderFields';

export const description: INodeProperties[] = [
	...createOrderAssetFields('spot', ['openOrder']),
	...createOrderExecutionAndSizingFields('spot', ['openOrder']),
	...createTpSlFields('spot', ['openOrder']),
];

export async function execute(
	this: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData[]> {
	const params = readCommonOrderParams.call(this, itemIndex, 'spot');

	const instrument = await fetchInstrument.call(this, {
		category: params.category,
		symbol: params.symbol,
	});

	const balanceResult = await getAvailableQuoteBalance.call(this, params.quoteCoin);

	let sizing: OrderSizingResult;
	let payload: BitgetPlaceOrderRequest;

	try {
		sizing = calculateSpotOrderSize({
			instrument,
			orderType: params.orderType,
			sizingMode: params.sizingMode,
			availableBalance: balanceResult.available,
			amountValue: params.amountValue,
			balancePercentage: params.balancePercentage,
			limitPrice: params.limitPrice,
			quoteCoin: params.quoteCoin,
		});

		payload = buildSpotBuyOrderPayload({
			symbol: params.symbol,
			orderType: params.orderType,
			qty: sizing.qty,
			limitPrice: params.limitPrice,
			pricePrecision: parseInstrumentPricePrecision(instrument),
			...params.tpSlInput,
		});
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error : String(error),
			{ itemIndex },
		);
	}

	const orderResponse = await placeOrder.call(this, payload);

	const result: IDataObject = {
		orderId: orderResponse.data.orderId,
		clientOid: orderResponse.data.clientOid ?? null,
		resource: 'spot',
		operation: 'openOrder',
		market: params.marketConfig.key,
		category: params.category,
		symbol: params.symbol,
		baseCoin: instrument.baseCoin,
		quoteCoin: params.quoteCoin,
		side: 'buy',
		orderType: params.orderType,
		sizingMode: params.sizingMode,
		availableQuoteBalance: balanceResult.available,
		targetQuoteAmount: sizing.targetQuoteAmount,
		estimatedQuoteAmount: sizing.estimatedQuoteAmount,
		qty: sizing.qty,
		qtyUnit: sizing.qtyUnit,
		price: payload.price ?? null,
		timeInForce: payload.timeInForce ?? null,
		takeProfit: params.tpSl.takeProfit
			? {
					triggerPrice: payload.takeProfit ?? null,
					limitPrice: payload.tpLimitPrice ?? null,
					triggerBy: payload.tpTriggerBy ?? null,
					orderType: payload.tpOrderType ?? null,
				}
			: null,
		stopLoss: params.tpSl.stopLoss
			? {
					triggerPrice: payload.stopLoss ?? null,
					limitPrice: payload.slLimitPrice ?? null,
					triggerBy: payload.slTriggerBy ?? null,
					orderType: payload.slOrderType ?? null,
				}
			: null,
		requestTime: orderResponse.requestTime,
		requestPayload: payload as unknown as IDataObject,
	};

	return this.helpers.returnJsonArray(result);
}
