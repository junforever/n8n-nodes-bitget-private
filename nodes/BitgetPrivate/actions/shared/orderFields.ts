import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import {
	getMarketConfig,
	MARKET_OPTIONS,
	ORDER_TYPE_REGISTRY,
	resolveBitgetCategory,
	validateMarketTradingHours,
	type BitgetCategory,
	type CloseSizingMode,
	type MarketConfig,
	type MarketKey,
	type OrderType,
	type PositionDirection,
	type ProductType,
	type QuoteCoin,
	type SizingMode,
} from '../../config/markets';
import type { BitgetInstrument } from '../../transport/bitgetPrivateApi';
import {
	validateAmountValue,
	validateBalancePercentage,
	validateLimitPrice,
	validateTpSlOptions,
	type TpSlInput,
	type ValidatedTpSl,
} from '../../utils/validation';

export type OperationHandler = (
	this: IExecuteFunctions,
	itemIndex: number,
) => Promise<INodeExecutionData[]>;

export interface ResolvedOrderBaseParams {
	marketConfig: MarketConfig;
	category: BitgetCategory;
	productType: ProductType;
	quoteCoin: QuoteCoin;
	symbol: string;
	orderType: OrderType;
	limitPrice?: number;
}

export interface ResolvedCommonOrderParams extends ResolvedOrderBaseParams {
	sizingMode: SizingMode;
	amountValue?: number;
	balancePercentage?: number;
	tpSl: ValidatedTpSl;
	tpSlInput: TpSlInput;
}

export interface ResolvedSpotSellParams extends ResolvedOrderBaseParams {
	sizingMode: SizingMode;
	amountValue?: number;
	balancePercentage?: number;
}

export interface ResolvedFuturesCloseParams extends ResolvedOrderBaseParams {
	direction: PositionDirection;
	closeSizingMode: CloseSizingMode;
	closePercentage: number;
}

export function createOrderAssetFields(
	resource: ProductType,
	operations: string[],
): INodeProperties[] {
	const displayOptions = {
		show: {
			resource: [resource],
			operation: operations,
		},
	};

	return [
		{
			displayName: 'Market',
			name: 'market',
			type: 'options',
			noDataExpression: true,
			displayOptions,
			options: MARKET_OPTIONS,
			default: 'crypto',
			description: 'Market to trade',
		},
		{
			displayName: 'Quote Currency Name or ID',
			name: 'quoteCoin',
			type: 'options',
			typeOptions: {
				loadOptionsMethod: 'getQuoteCoins',
				loadOptionsDependsOn: ['resource', 'market'],
			},
			displayOptions,
			default: '',
			required: true,
			description:
				'Quote currency for the trading pair. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		},
		{
			displayName: 'Asset Name or ID',
			name: 'symbol',
			type: 'options',
			typeOptions: {
				loadOptionsMethod: 'getAssets',
				loadOptionsDependsOn: ['resource', 'market', 'quoteCoin'],
			},
			displayOptions,
			default: '',
			required: true,
			description:
				'Base asset to trade. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		},
	];
}

export function createOrderTypeAndLimitPriceFields(
	resource: ProductType,
	operations: string[],
): INodeProperties[] {
	const baseShow = {
		resource: [resource],
		operation: operations,
	};

	return [
		{
			displayName: 'Order Type',
			name: 'orderType',
			type: 'options',
			noDataExpression: true,
			displayOptions: {
				show: baseShow,
			},
			options: [
				{
					name: ORDER_TYPE_REGISTRY.limit.displayName,
					value: ORDER_TYPE_REGISTRY.limit.key,
					description: 'Execute at the specified limit price or better (GTC)',
				},
				{
					name: ORDER_TYPE_REGISTRY.market.displayName,
					value: ORDER_TYPE_REGISTRY.market.key,
					description: 'Execute immediately at the best available market price',
				},
			],
			default: 'limit',
			description: 'Order execution type',
		},
		{
			displayName: 'Limit Price',
			name: 'limitPrice',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'e.g. 90000',
			displayOptions: {
				show: {
					...baseShow,
					orderType: ['limit'],
				},
			},
			description: 'Execution price for the limit order in quote currency',
		},
	];
}

export function createOrderExecutionAndSizingFields(
	resource: ProductType,
	operations: string[],
): INodeProperties[] {
	const baseShow = {
		resource: [resource],
		operation: operations,
	};

	const amountDescription =
		resource === 'futures'
			? 'Positive margin amount in quote currency to allocate to the position before leverage'
			: 'Positive amount in quote currency to allocate to the order';

	return [
		...createOrderTypeAndLimitPriceFields(resource, operations),
		{
			displayName: 'Sizing Mode',
			name: 'sizingMode',
			type: 'options',
			noDataExpression: true,
			displayOptions: {
				show: baseShow,
			},
			options: [
				{
					name: 'Account Percentage',
					value: 'percentage',
					description: 'Allocate a percentage (1-100%) of the available quote currency balance',
				},
				{
					name: 'Fixed Value (Quote)',
					value: 'value',
					description: 'Allocate a fixed positive amount in the selected quote currency',
				},
			],
			default: 'value',
			description: 'How to calculate the quote currency amount allocated to the order',
		},
		{
			displayName: 'Amount (Quote)',
			name: 'amountValue',
			type: 'number',
			typeOptions: {
				minValue: 0,
				numberPrecision: 8,
			},
			default: 100,
			required: true,
			displayOptions: {
				show: {
					...baseShow,
					sizingMode: ['value'],
				},
			},
			description: amountDescription,
		},
		{
			displayName: 'Balance Percentage (%)',
			name: 'balancePercentage',
			type: 'number',
			typeOptions: {
				minValue: 1,
				maxValue: 100,
				numberPrecision: 0,
			},
			default: 10,
			required: true,
			displayOptions: {
				show: {
					...baseShow,
					sizingMode: ['percentage'],
				},
			},
			description: 'Integer percentage (1 to 100) of the available quote currency balance to allocate',
		},
	];
}

export function createSpotSellFields(operations: string[]): INodeProperties[] {
	const baseShow = {
		resource: ['spot'],
		operation: operations,
	};

	return [
		{
			displayName: 'Market',
			name: 'market',
			type: 'options',
			noDataExpression: true,
			displayOptions: {
				show: baseShow,
			},
			options: MARKET_OPTIONS,
			default: 'crypto',
			description: 'Market to trade',
		},
		{
			displayName: 'Quote Currency Name or ID',
			name: 'quoteCoin',
			type: 'options',
			typeOptions: {
				loadOptionsMethod: 'getQuoteCoins',
				loadOptionsDependsOn: ['resource', 'market'],
			},
			displayOptions: {
				show: baseShow,
			},
			default: '',
			required: true,
			description:
				'Quote currency to receive when selling. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		},
		{
			displayName: 'Asset Name or ID',
			name: 'symbol',
			type: 'options',
			typeOptions: {
				loadOptionsMethod: 'getHeldSpotAssets',
				loadOptionsDependsOn: ['resource', 'market', 'quoteCoin'],
			},
			displayOptions: {
				show: baseShow,
			},
			default: '',
			required: true,
			description:
				'Held base asset to sell. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		},
		...createOrderTypeAndLimitPriceFields('spot', operations),
		{
			displayName: 'Sizing Mode',
			name: 'sizingMode',
			type: 'options',
			noDataExpression: true,
			displayOptions: {
				show: baseShow,
			},
			options: [
				{
					name: 'Available Balance Percentage',
					value: 'percentage',
					description: 'Sell an integer percentage (1-100%) of your asset holding',
				},
				{
					name: 'Fixed Value (Base Asset)',
					value: 'value',
					description: 'Sell a fixed positive quantity in the selected base asset',
				},
			],
			default: 'percentage',
			description: 'How to calculate the base asset quantity to sell',
		},
		{
			displayName: 'Amount (Base Asset)',
			name: 'amountValue',
			type: 'number',
			typeOptions: {
				minValue: 0,
				numberPrecision: 8,
			},
			default: 1,
			required: true,
			displayOptions: {
				show: {
					...baseShow,
					sizingMode: ['value'],
				},
			},
			description: 'Positive quantity in base asset to sell',
		},
		{
			displayName: 'Balance Percentage (%)',
			name: 'balancePercentage',
			type: 'number',
			typeOptions: {
				minValue: 1,
				maxValue: 100,
				numberPrecision: 0,
			},
			default: 100,
			required: true,
			displayOptions: {
				show: {
					...baseShow,
					sizingMode: ['percentage'],
				},
			},
			description: 'Integer percentage (1 to 100) of your asset holding to sell',
		},
	];
}

export function createTpSlFields(
	resource: ProductType,
	operations: string[],
): INodeProperties[] {
	const displayOptions = {
		show: {
			resource: [resource],
			operation: operations,
		},
	};

	return [
		{
			displayName: 'Take Profit Trigger Price',
			name: 'takeProfitTriggerPrice',
			type: 'string',
			default: '',
			placeholder: 'e.g. 98000',
			displayOptions,
			description:
				'Optional price at which the Take Profit order triggers. Must be paired with Take Profit Limit Price (Limit TP/SL mode).',
		},
		{
			displayName: 'Take Profit Limit Price',
			name: 'takeProfitLimitPrice',
			type: 'string',
			default: '',
			placeholder: 'e.g. 97900',
			displayOptions,
			description:
				'Optional limit execution price placed once Take Profit triggers. Required when Take Profit Trigger Price is set.',
		},
		{
			displayName: 'Stop Loss Trigger Price',
			name: 'stopLossTriggerPrice',
			type: 'string',
			default: '',
			placeholder: 'e.g. 85000',
			displayOptions,
			description:
				'Optional price at which the Stop Loss order triggers. Must be paired with Stop Loss Limit Price (Limit TP/SL mode).',
		},
		{
			displayName: 'Stop Loss Limit Price',
			name: 'stopLossLimitPrice',
			type: 'string',
			default: '',
			placeholder: 'e.g. 84900',
			displayOptions,
			description:
				'Optional limit execution price placed once Stop Loss triggers. Required when Stop Loss Trigger Price is set.',
		},
	];
}

export function parseInstrumentPricePrecision(instrument: BitgetInstrument): number | undefined {
	if (instrument.pricePrecision === undefined || instrument.pricePrecision.trim() === '') {
		return undefined;
	}
	const parsed = Number(instrument.pricePrecision.trim());
	if (!Number.isInteger(parsed) || parsed < 0) {
		return undefined;
	}
	return parsed;
}

function readOrderBaseParams(
	this: IExecuteFunctions,
	itemIndex: number,
	resource: ProductType,
): ResolvedOrderBaseParams {
	const market = this.getNodeParameter('market', itemIndex) as MarketKey;
	const quoteCoin = (this.getNodeParameter('quoteCoin', itemIndex) as string).trim() as QuoteCoin;
	const symbol = (this.getNodeParameter('symbol', itemIndex) as string).trim();
	const orderType = this.getNodeParameter('orderType', itemIndex) as OrderType;

	if (!quoteCoin) {
		throw new NodeOperationError(
			this.getNode(),
			"The 'Quote Currency' parameter must not be empty",
			{
				description: 'Select a valid quote currency from the list or provide one via expression.',
				itemIndex,
			},
		);
	}

	if (!symbol) {
		throw new NodeOperationError(this.getNode(), "The 'Asset' parameter must not be empty", {
			description: 'Select an asset from the list or provide a valid Bitget symbol.',
			itemIndex,
		});
	}

	try {
		const marketConfig = getMarketConfig(market);
		validateMarketTradingHours(marketConfig.key);
		const category = resolveBitgetCategory(marketConfig.key, resource, quoteCoin);

		const rawLimitPrice =
			orderType === 'limit' ? this.getNodeParameter('limitPrice', itemIndex) : undefined;
		const limitPrice = validateLimitPrice(rawLimitPrice, orderType);

		return {
			marketConfig,
			category,
			productType: resource,
			quoteCoin,
			symbol,
			orderType,
			limitPrice,
		};
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error.message : String(error),
			{ itemIndex },
		);
	}
}

function readSizingParams(
	this: IExecuteFunctions,
	itemIndex: number,
): {
	sizingMode: SizingMode;
	amountValue?: number;
	balancePercentage?: number;
} {
	const sizingMode = this.getNodeParameter('sizingMode', itemIndex) as SizingMode;

	try {
		if (sizingMode === 'value') {
			return {
				sizingMode,
				amountValue: validateAmountValue(this.getNodeParameter('amountValue', itemIndex)),
			};
		}

		if (sizingMode === 'percentage') {
			return {
				sizingMode,
				balancePercentage: validateBalancePercentage(
					this.getNodeParameter('balancePercentage', itemIndex),
				),
			};
		}

		throw new Error(`Unsupported sizing mode '${String(sizingMode)}'`);
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error.message : String(error),
			{ itemIndex },
		);
	}
}

export async function readExecutionEnvironment(this: IExecuteFunctions): Promise<string> {
	try {
		const credentials = await this.getCredentials('bitgetPrivateApi');
		return typeof credentials?.environment === 'string' && credentials.environment.trim() !== ''
			? credentials.environment
			: 'demo';
	} catch {
		return 'demo';
	}
}

export function readCommonOrderParams(
	this: IExecuteFunctions,
	itemIndex: number,
	resource: ProductType,
): ResolvedCommonOrderParams {
	const base = readOrderBaseParams.call(this, itemIndex, resource);
	const sizing = readSizingParams.call(this, itemIndex);

	try {
		const tpSlInput: TpSlInput = {
			takeProfitTriggerPrice: this.getNodeParameter(
				'takeProfitTriggerPrice',
				itemIndex,
				'',
			) as string | number,
			takeProfitLimitPrice: this.getNodeParameter('takeProfitLimitPrice', itemIndex, '') as
				| string
				| number,
			stopLossTriggerPrice: this.getNodeParameter('stopLossTriggerPrice', itemIndex, '') as
				| string
				| number,
			stopLossLimitPrice: this.getNodeParameter('stopLossLimitPrice', itemIndex, '') as
				| string
				| number,
		};

		const tpSl = validateTpSlOptions(tpSlInput);

		return {
			...base,
			...sizing,
			tpSl,
			tpSlInput,
		};
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error.message : String(error),
			{ itemIndex },
		);
	}
}

export function readSpotSellParams(
	this: IExecuteFunctions,
	itemIndex: number,
): ResolvedSpotSellParams {
	const base = readOrderBaseParams.call(this, itemIndex, 'spot');
	const sizing = readSizingParams.call(this, itemIndex);

	return {
		...base,
		...sizing,
	};
}

export function readFuturesCloseParams(
	this: IExecuteFunctions,
	itemIndex: number,
): ResolvedFuturesCloseParams {
	const base = readOrderBaseParams.call(this, itemIndex, 'futures');
	const direction = this.getNodeParameter('direction', itemIndex) as PositionDirection;

	if (direction !== 'long' && direction !== 'short') {
		throw new NodeOperationError(
			this.getNode(),
			`Invalid futures direction '${String(direction)}': expected 'long' or 'short'`,
			{ itemIndex },
		);
	}

	try {
		const closePercentage = validateBalancePercentage(
			this.getNodeParameter('closePercentage', itemIndex),
		);

		return {
			...base,
			direction,
			closeSizingMode: 'percentage',
			closePercentage,
		};
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error.message : String(error),
			{ itemIndex },
		);
	}
}
