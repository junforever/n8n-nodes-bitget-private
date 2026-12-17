import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import {
	fetchInstrument,
	fetchTicker,
	getAvailableCoinBalance,
	placeOrder,
	type BitgetPlaceOrderRequest,
} from '../../transport/bitgetPrivateApi';
import { buildSpotSellOrderPayload } from '../../utils/orderPayload';
import { calculateSpotSellOrderSize, type OrderSizingResult } from '../../utils/orderSizing';
import {
	createSpotSellFields,
	parseInstrumentPricePrecision,
	readExecutionEnvironment,
	readSpotSellParams,
} from '../shared/orderFields';

export const description: INodeProperties[] = [...createSpotSellFields(['sellAsset'])];

export async function execute(
	this: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData[]> {
	const params = readSpotSellParams.call(this, itemIndex);
	const environment = await readExecutionEnvironment.call(this);

	const instrument = await fetchInstrument.call(this, {
		category: params.category,
		symbol: params.symbol,
	});

	const balanceResult = await getAvailableCoinBalance.call(this, instrument.baseCoin);

	let referencePrice: number | string;
	if (params.orderType === 'limit') {
		referencePrice = params.limitPrice as number;
	} else {
		const tickerResponse = await fetchTicker.call(this, {
			category: params.category,
			symbol: params.symbol,
		});
		referencePrice = tickerResponse.data.lastPrice;
	}

	let sizing: OrderSizingResult;
	let payload: BitgetPlaceOrderRequest;

	try {
		sizing = calculateSpotSellOrderSize({
			instrument,
			orderType: params.orderType,
			sizingMode: params.sizingMode,
			amountValue: params.amountValue,
			balancePercentage: params.balancePercentage,
			availableBalance: balanceResult.available,
			lockedBalance: balanceResult.locked,
			referencePrice,
		});

		payload = buildSpotSellOrderPayload({
			symbol: params.symbol,
			orderType: params.orderType,
			qty: sizing.qty,
			limitPrice: params.limitPrice,
			pricePrecision: parseInstrumentPricePrecision(instrument),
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
		environment,
		resource: 'spot',
		operation: 'sellAsset',
		market: params.marketConfig.key,
		category: params.category,
		symbol: params.symbol,
		baseCoin: instrument.baseCoin,
		quoteCoin: params.quoteCoin,
		side: 'sell',
		orderType: params.orderType,
		sizing: {
			mode: params.sizingMode,
			availableBalance: balanceResult.available,
			lockedBalance: balanceResult.locked,
			totalBalance: balanceResult.balance,
			amountValue: params.amountValue ?? null,
			balancePercentage: params.balancePercentage ?? null,
			referencePrice: sizing.referencePrice ?? null,
			estimatedQuoteAmount: sizing.estimatedQuoteAmount,
		},
		computedQty: sizing.qty,
		qty: sizing.qty,
		qtyUnit: sizing.qtyUnit,
		price: payload.price ?? null,
		timeInForce: payload.timeInForce ?? null,
		requestTime: orderResponse.requestTime,
		requestPayload: payload as unknown as IDataObject,
		rawResponse: orderResponse as unknown as IDataObject,
	};

	return this.helpers.returnJsonArray(result);
}
