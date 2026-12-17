import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import type {
	BitgetCategory,
	PositionDirection,
} from '../../config/markets';
import {
	fetchAccountSettings,
	fetchInstrument,
	fetchTicker,
	getAvailableQuoteBalance,
	placeOrder,
	setLeverage,
	type BitgetInstrument,
	type BitgetPlaceOrderRequest,
	type BitgetSetLeverageRequest,
} from '../../transport/bitgetPrivateApi';
import { buildFuturesIsolatedOrderPayload } from '../../utils/orderPayload';
import { calculateFuturesOrderSize, type OrderSizingResult } from '../../utils/orderSizing';
import { formatDecimalNumber, parsePositiveFloat } from '../../utils/validation';
import {
	createOrderAssetFields,
	createOrderExecutionAndSizingFields,
	createTpSlFields,
	parseInstrumentPricePrecision,
	readCommonOrderParams,
} from '../shared/orderFields';

const futuresDisplayOptions = {
	show: {
		resource: ['futures'],
		operation: ['openOrder'],
	},
};

export const description: INodeProperties[] = [
	...createOrderAssetFields('futures', ['openOrder']),
	{
		displayName:
			'Isolated margin mode is enforced in v1. Cross margin support is planned for a future release.',
		name: 'marginModeNotice',
		type: 'notice',
		default: '',
		displayOptions: futuresDisplayOptions,
	},
	{
		displayName: 'Direction',
		name: 'direction',
		type: 'options',
		noDataExpression: true,
		displayOptions: futuresDisplayOptions,
		options: [
			{
				name: 'Long',
				value: 'long',
				description: 'Open a long futures position (buy)',
			},
			{
				name: 'Short',
				value: 'short',
				description: 'Open a short futures position (sell)',
			},
		],
		default: 'long',
		description: 'Position direction for the futures order',
	},
	{
		displayName: 'Leverage Name or ID',
		name: 'leverage',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getLeverageOptions',
			loadOptionsDependsOn: ['market', 'quoteCoin', 'symbol'],
		},
		displayOptions: futuresDisplayOptions,
		default: '',
		required: true,
		description:
			'Leverage multiplier for the isolated position. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	...createOrderExecutionAndSizingFields('futures', ['openOrder']),
	...createTpSlFields('futures', ['openOrder']),
];

function validateLeverageBounds(leverage: number, instrument: BitgetInstrument): void {
	if (!Number.isInteger(leverage)) {
		throw new Error(
			`Invalid leverage '${formatDecimalNumber(leverage)}': expected a positive integer multiplier`,
		);
	}

	const minLeverage =
		instrument.minLeverage !== undefined ? Number(instrument.minLeverage) : undefined;
	const maxLeverage =
		instrument.maxLeverage !== undefined ? Number(instrument.maxLeverage) : undefined;

	if (
		minLeverage !== undefined &&
		Number.isFinite(minLeverage) &&
		leverage < minLeverage
	) {
		throw new Error(
			`Selected leverage ${leverage}x is below minimum leverage ${minLeverage}x for ${instrument.symbol}`,
		);
	}

	if (
		maxLeverage !== undefined &&
		Number.isFinite(maxLeverage) &&
		leverage > maxLeverage
	) {
		throw new Error(
			`Selected leverage ${leverage}x exceeds maximum leverage ${maxLeverage}x for ${instrument.symbol}`,
		);
	}
}

export async function execute(
	this: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData[]> {
	const params = readCommonOrderParams.call(this, itemIndex, 'futures');
	const direction = this.getNodeParameter('direction', itemIndex) as PositionDirection;
	const rawLeverage = this.getNodeParameter('leverage', itemIndex);

	if (direction !== 'long' && direction !== 'short') {
		throw new NodeOperationError(
			this.getNode(),
			`Invalid futures direction '${String(direction)}': expected 'long' or 'short'`,
			{ itemIndex },
		);
	}

	let validatedLeverage: number;
	try {
		validatedLeverage = parsePositiveFloat(rawLeverage, 'leverage');
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error : String(error),
			{ itemIndex },
		);
	}

	const instrument = await fetchInstrument.call(this, {
		category: params.category,
		symbol: params.symbol,
	});

	try {
		validateLeverageBounds(validatedLeverage, instrument);
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error : String(error),
			{ itemIndex },
		);
	}

	const balanceResult = await getAvailableQuoteBalance.call(this, params.quoteCoin);

	let tickerLastPrice: string | undefined;
	if (params.orderType === 'market') {
		const tickerResponse = await fetchTicker.call(this, {
			category: params.category,
			symbol: params.symbol,
		});
		tickerLastPrice = tickerResponse.data.lastPrice;
	}

	let sizing: OrderSizingResult;
	try {
		sizing = calculateFuturesOrderSize({
			instrument,
			orderType: params.orderType,
			sizingMode: params.sizingMode,
			availableBalance: balanceResult.available,
			leverage: validatedLeverage,
			sizingBasis: 'margin',
			amountValue: params.amountValue,
			balancePercentage: params.balancePercentage,
			limitPrice: params.limitPrice,
			tickerLastPrice,
			quoteCoin: params.quoteCoin,
		});
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error : String(error),
			{ itemIndex },
		);
	}

	const accountSettings = await fetchAccountSettings.call(this);
	const holdMode = accountSettings.data.holdMode || 'one_way_mode';
	const futuresCategory = params.category as Exclude<BitgetCategory, 'SPOT'>;
	const leverageStr = formatDecimalNumber(validatedLeverage);

	const leverageRequest: BitgetSetLeverageRequest =
		holdMode === 'hedge_mode'
			? direction === 'long'
				? {
						category: futuresCategory,
						symbol: params.symbol,
						marginMode: 'isolated',
						longLeverage: leverageStr,
					}
				: {
						category: futuresCategory,
						symbol: params.symbol,
						marginMode: 'isolated',
						shortLeverage: leverageStr,
					}
			: {
					category: futuresCategory,
					symbol: params.symbol,
					marginMode: 'isolated',
					leverage: leverageStr,
				};

	await setLeverage.call(this, leverageRequest);

	let payload: BitgetPlaceOrderRequest;
	try {
		payload = buildFuturesIsolatedOrderPayload({
			category: futuresCategory,
			symbol: params.symbol,
			direction,
			orderType: params.orderType,
			qty: sizing.qty,
			holdMode,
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
		resource: 'futures',
		operation: 'openOrder',
		market: params.marketConfig.key,
		category: futuresCategory,
		symbol: params.symbol,
		baseCoin: instrument.baseCoin,
		quoteCoin: params.quoteCoin,
		direction,
		side: payload.side,
		marginMode: 'isolated',
		holdMode,
		leverage: validatedLeverage,
		orderType: params.orderType,
		sizingMode: params.sizingMode,
		sizingBasis: sizing.sizingBasis ?? 'margin',
		availableQuoteBalance: balanceResult.available,
		targetQuoteAmount: sizing.targetQuoteAmount,
		notionalQuote: sizing.notionalQuote ?? null,
		estimatedQuoteAmount: sizing.estimatedQuoteAmount,
		referencePrice: sizing.referencePrice ?? null,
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
