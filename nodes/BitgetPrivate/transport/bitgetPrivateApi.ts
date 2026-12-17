import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

import type {
	BitgetCategory,
	HoldMode,
	MarginMode,
	OrderSide,
	OrderType,
	PositionDirection,
	QuoteCoin,
	TimeInForce,
	TpSlOrderType,
} from '../config/markets';
import {
	BITGET_V3_BASE_URL,
	buildSignedRequest,
	parseBitgetCredentials,
	parseBitgetErrorPayload,
} from './signing';

export interface BitgetApiResponse<T> {
	code: string;
	msg: string;
	requestTime: number;
	data: T;
}

export interface BitgetInstrument {
	symbol: string;
	category: string;
	baseCoin: string;
	quoteCoin: string;
	instrumentType?: string;
	symbolType?: string;
	fullName?: string;
	status: string;
	minOrderQty?: string;
	maxOrderQty?: string;
	maxMarketOrderQty?: string;
	minOrderAmount?: string;
	maxMarketOrderAmount?: string;
	pricePrecision?: string;
	quantityPrecision?: string;
	quotePrecision?: string;
	priceMultiplier?: string;
	quantityMultiplier?: string;
	minLeverage?: string;
	maxLeverage?: string;
	type?: string;
}

export interface BitgetTicker {
	symbol: string;
	category: string;
	ts: string;
	lastPrice: string;
	markPrice?: string;
	indexPrice?: string;
	ask1Price?: string;
	bid1Price?: string;
}

export interface BitgetAccountAssetItem {
	coin: string;
	equity: string;
	usdValue?: string;
	balance: string;
	available: string;
	debt?: string;
	locked?: string;
	bonus?: string;
}

export interface BitgetAccountAssetsData {
	accountEquity?: string;
	usdtEquity?: string;
	btcEquity?: string;
	unrealisedPnl?: string;
	effEquity?: string;
	mgnRatio?: string;
	assets: BitgetAccountAssetItem[];
}

export interface BitgetSymbolConfig {
	symbol: string;
	category: string;
	marginMode?: string;
	leverage?: string;
	longLeverage?: string;
	shortLeverage?: string;
}

export interface BitgetAccountSettings {
	accountMode?: string;
	assetMode?: string;
	holdMode: HoldMode | string;
	symbolConfigList?: BitgetSymbolConfig[];
}

export interface BitgetSetLeverageRequest {
	category: Exclude<BitgetCategory, 'SPOT'>;
	symbol: string;
	marginMode: MarginMode;
	leverage?: string;
	longLeverage?: string;
	shortLeverage?: string;
	posSide?: PositionDirection;
}

export interface BitgetSetLeverageResponse {
	category?: string;
	symbol?: string;
	marginMode?: string;
	leverage?: string;
	longLeverage?: string;
	shortLeverage?: string;
}

export interface BitgetPlaceOrderRequest {
	category: BitgetCategory;
	symbol: string;
	side: OrderSide;
	orderType: OrderType;
	qty: string;
	price?: string;
	timeInForce?: TimeInForce;
	marginMode?: MarginMode;
	posSide?: PositionDirection;
	reduceOnly?: 'yes' | 'no';
	takeProfit?: string;
	tpTriggerBy?: 'market' | 'mark';
	tpOrderType?: TpSlOrderType;
	tpLimitPrice?: string;
	stopLoss?: string;
	slTriggerBy?: 'market' | 'mark';
	slOrderType?: TpSlOrderType;
	slLimitPrice?: string;
	clientOid?: string;
}

export interface BitgetPlaceOrderResponse {
	orderId: string;
	clientOid?: string;
}

export interface BitgetPositionItem {
	category: string;
	symbol: string;
	marginCoin: string;
	holdMode: HoldMode | string;
	posSide: PositionDirection | string;
	marginMode: MarginMode | string;
	positionBalance?: string;
	available: string;
	frozen: string;
	total: string;
	leverage?: string;
	unrealisedPnl?: string;
	openPriceAvg?: string;
	markPrice?: string;
	liquidationPrice?: string;
	cashDividend?: string;
}

export interface BitgetCurrentPositionsData {
	list?: BitgetPositionItem[];
}

export interface AvailableCoinBalanceResult {
	coin: string;
	available: number;
	locked: number;
	balance: number;
	rawAvailable: string;
	rawLocked: string;
	assetsData: BitgetAccountAssetsData;
}

export interface AvailableQuoteBalanceResult {
	coin: QuoteCoin;
	available: number;
	rawAvailable: string;
	assetsData: BitgetAccountAssetsData;
}

function assertBitgetSuccess<T>(
	context: IExecuteFunctions | ILoadOptionsFunctions,
	endpoint: string,
	rawResponse: BitgetApiResponse<T> | undefined,
): BitgetApiResponse<T> {
	if (!rawResponse || rawResponse.code !== '00000') {
		const code = rawResponse?.code ?? 'unknown';
		const msg = rawResponse?.msg ?? 'Unexpected response from Bitget API';
		throw new NodeApiError(context.getNode(), (rawResponse ?? {}) as unknown as JsonObject, {
			message: `Bitget API returned status code ${code} on '${endpoint}': ${msg}`,
			description: 'Verify your parameters, credentials, and account permissions, then try again.',
		});
	}

	const parsedRequestTime = Number(rawResponse.requestTime);
	return {
		...rawResponse,
		requestTime: Number.isFinite(parsedRequestTime) ? parsedRequestTime : Date.now(),
	};
}

export async function bitgetPublicRequest<T>(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	endpoint: string,
	qs?: IDataObject,
): Promise<BitgetApiResponse<T>> {
	const options: IHttpRequestOptions = {
		method: 'GET',
		url: `${BITGET_V3_BASE_URL}${endpoint}`,
		qs,
		json: true,
	};

	let rawResponse: BitgetApiResponse<T>;
	try {
		rawResponse = (await this.helpers.httpRequest(options)) as BitgetApiResponse<T>;
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			message: `Bitget public API request to '${endpoint}' failed`,
			description: 'Verify network connectivity and request parameters, then try again.',
		});
	}

	return assertBitgetSuccess(this, endpoint, rawResponse);
}

async function buildSignedPrivateHttpRequest(
	context: IExecuteFunctions | ILoadOptionsFunctions,
	method: 'GET' | 'POST',
	endpoint: string,
	params?: {
		qs?: IDataObject;
		body?: IDataObject;
	},
): Promise<IHttpRequestOptions> {
	const rawCredentials = (await context.getCredentials('bitgetPrivateApi')) as Record<
		string,
		unknown
	>;
	const credentials = parseBitgetCredentials(rawCredentials);
	const signed = await buildSignedRequest({
		credentials,
		method,
		endpoint,
		qs: params?.qs as Record<string, unknown> | undefined,
		body: params?.body,
	});

	return {
		method,
		url: signed.fullUrl,
		body: signed.bodyString || undefined,
		headers: signed.headers as unknown as IDataObject,
		json: true,
		ignoreHttpStatusErrors: true,
	};
}

export async function bitgetPrivateRequest<T>(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	method: 'GET' | 'POST',
	endpoint: string,
	params?: {
		qs?: IDataObject;
		body?: IDataObject;
	},
): Promise<BitgetApiResponse<T>> {
	let rawResponse: BitgetApiResponse<T>;
	try {
		const signedOptions = await buildSignedPrivateHttpRequest(this, method, endpoint, params);
		rawResponse = (await this.helpers.httpRequest(signedOptions)) as BitgetApiResponse<T>;
	} catch (error) {
		const errRecord = error as { response?: { body?: unknown }; cause?: { response?: { body?: unknown } } };
		const parsedError = parseBitgetErrorPayload(
			errRecord?.response?.body ?? errRecord?.cause?.response?.body,
		);
		const message = parsedError?.code
			? `Bitget API returned status code ${parsedError.code} on '${endpoint}': ${parsedError.msg ?? 'Unexpected error'}`
			: `Bitget private API request to '${endpoint}' failed`;

		throw new NodeApiError(this.getNode(), error as JsonObject, {
			message,
			description:
				'Verify your Bitget Private API credentials, permissions, and order parameters, then try again.',
		});
	}

	return assertBitgetSuccess(this, endpoint, rawResponse);
}

export async function fetchInstruments(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	category: BitgetCategory,
): Promise<BitgetInstrument[]> {
	const response = await bitgetPublicRequest.call(this, '/api/v3/market/instruments', {
		category,
	});
	const data = response.data as BitgetInstrument[] | undefined;
	return Array.isArray(data) ? data : [];
}

export async function fetchInstrument(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	params: {
		category: BitgetCategory;
		symbol: string;
	},
): Promise<BitgetInstrument> {
	const response = (await bitgetPublicRequest.call(this, '/api/v3/market/instruments', {
		category: params.category,
		symbol: params.symbol,
	})) as BitgetApiResponse<BitgetInstrument[]>;

	const instruments = Array.isArray(response.data) ? response.data : [];
	const match = instruments.find((inst) => inst.symbol === params.symbol);
	if (!match) {
		throw new NodeApiError(this.getNode(), response as unknown as JsonObject, {
			message: `Instrument '${params.symbol}' was not found in category '${params.category}'`,
			description: 'Verify that the selected symbol is valid and currently listed on Bitget.',
		});
	}

	return match;
}

export async function fetchTicker(
	this: IExecuteFunctions,
	params: {
		category: BitgetCategory;
		symbol: string;
	},
): Promise<BitgetApiResponse<BitgetTicker>> {
	const response = (await bitgetPublicRequest.call(this, '/api/v3/market/tickers', {
		category: params.category,
		symbol: params.symbol,
	})) as BitgetApiResponse<BitgetTicker[]>;

	const tickers = Array.isArray(response.data) ? response.data : [];
	const ticker = tickers.find((item) => item.symbol === params.symbol) ?? tickers[0];
	if (!ticker) {
		throw new NodeApiError(this.getNode(), response as unknown as JsonObject, {
			message: `No ticker data returned for symbol '${params.symbol}' in '${params.category}'`,
			description: 'Verify that the selected asset is online and actively traded on Bitget.',
		});
	}

	return {
		...response,
		data: ticker,
	};
}

export async function fetchAccountAssets(
	this: IExecuteFunctions | ILoadOptionsFunctions,
): Promise<BitgetApiResponse<BitgetAccountAssetsData>> {
	return bitgetPrivateRequest.call(
		this,
		'GET',
		'/api/v3/account/assets',
	) as Promise<BitgetApiResponse<BitgetAccountAssetsData>>;
}

export async function getAvailableCoinBalance(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	coin: string,
): Promise<AvailableCoinBalanceResult> {
	const response = await fetchAccountAssets.call(this);
	const assetsData = response.data ?? { assets: [] };
	const assets = Array.isArray(assetsData.assets) ? assetsData.assets : [];
	const asset = assets.find((item) => item.coin.toUpperCase() === coin.toUpperCase());

	if (!asset) {
		return {
			coin,
			available: 0,
			locked: 0,
			balance: 0,
			rawAvailable: '0',
			rawLocked: '0',
			assetsData,
		};
	}

	const rawAvailable = asset.available ?? '0';
	const rawLocked = asset.locked ?? '0';
	const rawBalance = asset.balance ?? '0';
	const available = Number(rawAvailable);
	const locked = Number(rawLocked);
	const balance = Number(rawBalance);

	if (
		!Number.isFinite(available) ||
		available < 0 ||
		!Number.isFinite(locked) ||
		locked < 0 ||
		!Number.isFinite(balance)
	) {
		throw new NodeApiError(this.getNode(), response as unknown as JsonObject, {
			message: `Invalid balance values returned for '${coin}' (available='${rawAvailable}', locked='${rawLocked}', balance='${rawBalance}')`,
			description: 'Check your Unified Trading Account balance state on Bitget.',
		});
	}

	return {
		coin,
		available,
		locked,
		balance,
		rawAvailable,
		rawLocked,
		assetsData,
	};
}

export async function getAvailableQuoteBalance(
	this: IExecuteFunctions,
	quoteCoin: QuoteCoin,
): Promise<AvailableQuoteBalanceResult> {
	const result = await getAvailableCoinBalance.call(this, quoteCoin);
	return {
		coin: quoteCoin,
		available: result.available,
		rawAvailable: result.rawAvailable,
		assetsData: result.assetsData,
	};
}

export async function fetchCurrentPositions(
	this: IExecuteFunctions,
	params: {
		category: Exclude<BitgetCategory, 'SPOT'>;
		symbol?: string;
	},
): Promise<BitgetApiResponse<BitgetPositionItem[]>> {
	const qs: IDataObject = {
		category: params.category,
	};
	if (params.symbol) {
		qs.symbol = params.symbol;
	}

	const response = (await bitgetPrivateRequest.call(
		this,
		'GET',
		'/api/v3/position/current-position',
		{ qs },
	)) as BitgetApiResponse<BitgetCurrentPositionsData | BitgetPositionItem[]>;

	const rawData = response.data;
	const positions = Array.isArray(rawData)
		? rawData
		: Array.isArray(rawData?.list)
			? rawData.list
			: [];

	return {
		...response,
		data: positions,
	};
}

export async function fetchAccountSettings(
	this: IExecuteFunctions,
): Promise<BitgetApiResponse<BitgetAccountSettings>> {
	return bitgetPrivateRequest.call(
		this,
		'GET',
		'/api/v3/account/settings',
	) as Promise<BitgetApiResponse<BitgetAccountSettings>>;
}

export async function setLeverage(
	this: IExecuteFunctions,
	params: BitgetSetLeverageRequest,
): Promise<BitgetApiResponse<BitgetSetLeverageResponse>> {
	return bitgetPrivateRequest.call(this, 'POST', '/api/v3/account/set-leverage', {
		body: params as unknown as IDataObject,
	}) as Promise<BitgetApiResponse<BitgetSetLeverageResponse>>;
}

export async function placeOrder(
	this: IExecuteFunctions,
	payload: BitgetPlaceOrderRequest,
): Promise<BitgetApiResponse<BitgetPlaceOrderResponse>> {
	return bitgetPrivateRequest.call(this, 'POST', '/api/v3/trade/place-order', {
		body: payload as unknown as IDataObject,
	}) as Promise<BitgetApiResponse<BitgetPlaceOrderResponse>>;
}
