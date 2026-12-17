import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import type { BitgetCategory } from '../../config/markets';
import {
	fetchAccountSettings,
	fetchCurrentPositions,
	fetchInstrument,
	fetchTicker,
	placeOrder,
	type BitgetPlaceOrderRequest,
} from '../../transport/bitgetPrivateApi';
import { buildFuturesClosePositionPayload } from '../../utils/orderPayload';
import { calculateFuturesCloseOrderSize, type OrderSizingResult } from '../../utils/orderSizing';
import {
	createOrderAssetFields,
	createOrderTypeAndLimitPriceFields,
	parseInstrumentPricePrecision,
	readExecutionEnvironment,
	readFuturesCloseParams,
} from '../shared/orderFields';

const closeDisplayOptions = {
	show: {
		resource: ['futures'],
		operation: ['closePosition'],
	},
};

export const description: INodeProperties[] = [
	...createOrderAssetFields('futures', ['closePosition']),
	{
		displayName:
			'Only Isolated margin positions are closed in v1. Cross margin support is planned for a future release.',
		name: 'marginModeNotice',
		type: 'notice',
		default: '',
		displayOptions: closeDisplayOptions,
	},
	{
		displayName: 'Direction',
		name: 'direction',
		type: 'options',
		noDataExpression: true,
		displayOptions: closeDisplayOptions,
		options: [
			{
				name: 'Long',
				value: 'long',
				description: 'Close an open long futures position (places a sell order)',
			},
			{
				name: 'Short',
				value: 'short',
				description: 'Close an open short futures position (places a buy order)',
			},
		],
		default: 'long',
		description: 'Direction of the open isolated futures position to close',
	},
	...createOrderTypeAndLimitPriceFields('futures', ['closePosition']),
	{
		displayName: 'Close Percentage (%)',
		name: 'closePercentage',
		type: 'number',
		typeOptions: {
			minValue: 1,
			maxValue: 100,
			numberPrecision: 0,
		},
		default: 100,
		required: true,
		displayOptions: closeDisplayOptions,
		description: 'Integer percentage (1 to 100) of the open isolated position to close',
	},
];

export async function execute(
	this: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData[]> {
	const params = readFuturesCloseParams.call(this, itemIndex);
	const environment = await readExecutionEnvironment.call(this);
	const futuresCategory = params.category as Exclude<BitgetCategory, 'SPOT'>;

	const instrument = await fetchInstrument.call(this, {
		category: futuresCategory,
		symbol: params.symbol,
	});

	const accountSettings = await fetchAccountSettings.call(this);
	const holdMode = accountSettings.data.holdMode || 'one_way_mode';

	const positionsResponse = await fetchCurrentPositions.call(this, {
		category: futuresCategory,
		symbol: params.symbol,
	});

	const position = positionsResponse.data.find(
		(pos) =>
			pos.symbol === params.symbol &&
			pos.marginMode.toLowerCase() === 'isolated' &&
			pos.posSide.toLowerCase() === params.direction &&
			Number(pos.total) > 0,
	);

	if (!position) {
		throw new NodeOperationError(
			this.getNode(),
			`No open isolated ${params.direction} position found for '${params.symbol}' in '${futuresCategory}'`,
			{
				description:
					'Verify that an isolated position in the selected direction currently has a positive size.',
				itemIndex,
			},
		);
	}

	let referencePrice: number | string;
	if (params.orderType === 'limit') {
		referencePrice = params.limitPrice as number;
	} else {
		const tickerResponse = await fetchTicker.call(this, {
			category: futuresCategory,
			symbol: params.symbol,
		});
		referencePrice = tickerResponse.data.lastPrice;
	}

	let sizing: OrderSizingResult;
	let payload: BitgetPlaceOrderRequest;

	try {
		sizing = calculateFuturesCloseOrderSize({
			instrument,
			position,
			orderType: params.orderType,
			closeSizingMode: params.closeSizingMode,
			closePercentage: params.closePercentage,
			referencePrice,
		});

		payload = buildFuturesClosePositionPayload({
			category: futuresCategory,
			symbol: params.symbol,
			direction: params.direction,
			orderType: params.orderType,
			qty: sizing.qty,
			holdMode,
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
		resource: 'futures',
		operation: 'closePosition',
		market: params.marketConfig.key,
		category: futuresCategory,
		symbol: params.symbol,
		baseCoin: instrument.baseCoin,
		quoteCoin: params.quoteCoin,
		direction: params.direction,
		side: payload.side,
		marginMode: 'isolated',
		holdMode,
		orderType: params.orderType,
		closePercentage: params.closePercentage,
		sizing: {
			mode: params.closeSizingMode,
			positionTotal: Number(position.total),
			positionAvailable: Number(position.available),
			positionFrozen: Number(position.frozen),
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
