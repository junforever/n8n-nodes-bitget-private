import type { ILoadOptionsFunctions, INodePropertyOptions } from 'n8n-workflow';

import {
	EXCLUDED_SPOT_SELL_COINS,
	getMarketConfig,
	resolveBitgetCategory,
	type ProductType,
	type QuoteCoin,
} from '../config/markets';
import {
	fetchAccountAssets,
	fetchInstrument,
	fetchInstruments,
	type BitgetAccountAssetItem,
} from '../transport/bitgetPrivateApi';

export const loadOptions = {
	async getQuoteCoins(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const market = (this.getCurrentNodeParameter('market') as string | undefined) || 'crypto';
		const resource = this.getCurrentNodeParameter('resource') as ProductType | undefined;

		if (!resource) {
			return [];
		}

		const marketConfig = getMarketConfig(market);
		const quoteCoins = marketConfig.supportedQuoteCoins[resource] ?? [];

		return quoteCoins.map((quoteCoin) => ({
			name: quoteCoin,
			value: quoteCoin,
		}));
	},

	async getAssets(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const market = (this.getCurrentNodeParameter('market') as string | undefined) || 'crypto';
		const resource = this.getCurrentNodeParameter('resource') as ProductType | undefined;
		const quoteCoin = this.getCurrentNodeParameter('quoteCoin') as QuoteCoin | undefined;

		if (!resource || !quoteCoin) {
			return [];
		}

		const marketConfig = getMarketConfig(market);
		const category = resolveBitgetCategory(marketConfig.key, resource, quoteCoin);
		const instruments = await fetchInstruments.call(this, category);

		const options: INodePropertyOptions[] = instruments
			.filter((inst) => {
				const instrumentType = (inst.instrumentType ?? inst.symbolType ?? '').toLowerCase();
				return (
					inst.status === 'online' &&
					inst.quoteCoin === quoteCoin &&
					instrumentType === marketConfig.instrumentType.toLowerCase()
				);
			})
			.map((inst) => ({
				name: inst.fullName ? `${inst.baseCoin} (${inst.fullName})` : inst.baseCoin,
				value: inst.symbol,
			}));

		options.sort((a, b) => a.name.localeCompare(b.name));
		return options;
	},

	async getHeldSpotAssets(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const market = (this.getCurrentNodeParameter('market') as string | undefined) || 'crypto';
		const quoteCoin = this.getCurrentNodeParameter('quoteCoin') as QuoteCoin | undefined;

		if (!quoteCoin) {
			return [];
		}

		const marketConfig = getMarketConfig(market);
		const category = resolveBitgetCategory(marketConfig.key, 'spot', quoteCoin);

		const [assetsResponse, instruments] = await Promise.all([
			fetchAccountAssets.call(this),
			fetchInstruments.call(this, category),
		]);

		const balanceMap = new Map<string, BitgetAccountAssetItem>();
		const assets = Array.isArray(assetsResponse.data?.assets) ? assetsResponse.data.assets : [];
		for (const asset of assets) {
			balanceMap.set(asset.coin.toUpperCase(), asset);
		}

		const excludedCoins = new Set<string>(EXCLUDED_SPOT_SELL_COINS);
		const options: INodePropertyOptions[] = [];

		for (const inst of instruments) {
			const instrumentType = (inst.instrumentType ?? inst.symbolType ?? '').toLowerCase();
			if (
				inst.status !== 'online' ||
				inst.quoteCoin !== quoteCoin ||
				instrumentType !== marketConfig.instrumentType.toLowerCase()
			) {
				continue;
			}

			const baseCoinUpper = inst.baseCoin.toUpperCase();
			if (excludedCoins.has(baseCoinUpper)) {
				continue;
			}

			const asset = balanceMap.get(baseCoinUpper);
			if (!asset) {
				continue;
			}

			const available = Number(asset.available ?? '0');
			const locked = Number(asset.locked ?? '0');
			const balance = Number(asset.balance ?? '0');
			const hasHolding =
				(Number.isFinite(available) && available > 0) ||
				(Number.isFinite(locked) && locked > 0) ||
				(Number.isFinite(balance) && balance > 0);

			if (!hasHolding) {
				continue;
			}

			const label =
				Number.isFinite(locked) && locked > 0
					? `${inst.baseCoin} (Available: ${asset.available} | Locked: ${asset.locked})`
					: `${inst.baseCoin} (Available: ${asset.available})`;

			options.push({
				name: label,
				value: inst.symbol,
			});
		}

		options.sort((a, b) => a.name.localeCompare(b.name));
		return options;
	},

	async getLeverageOptions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
		const market = (this.getCurrentNodeParameter('market') as string | undefined) || 'crypto';
		const quoteCoin = this.getCurrentNodeParameter('quoteCoin') as QuoteCoin | undefined;
		const symbol = this.getCurrentNodeParameter('symbol') as string | undefined;

		if (!quoteCoin || !symbol) {
			throw new Error(
				'Quote currency and asset must be selected before loading futures leverage options.',
			);
		}

		const marketConfig = getMarketConfig(market);
		const category = resolveBitgetCategory(marketConfig.key, 'futures', quoteCoin);
		const instrument = await fetchInstrument.call(this, { category, symbol });

		if (instrument.minLeverage === undefined || instrument.maxLeverage === undefined) {
			throw new Error(
				`Instrument '${symbol}' in '${category}' did not return minLeverage/maxLeverage bounds.`,
			);
		}

		const minLeverage = Number(instrument.minLeverage);
		const maxLeverage = Number(instrument.maxLeverage);

		if (
			!Number.isInteger(minLeverage) ||
			!Number.isInteger(maxLeverage) ||
			minLeverage < 1 ||
			maxLeverage < minLeverage
		) {
			throw new Error(
				`Invalid leverage bounds returned for '${symbol}' in '${category}': minLeverage='${instrument.minLeverage}', maxLeverage='${instrument.maxLeverage}'.`,
			);
		}

		const options: INodePropertyOptions[] = [];
		for (let leverage = minLeverage; leverage <= maxLeverage; leverage++) {
			options.push({
				name: `${leverage}x`,
				value: String(leverage),
			});
		}

		return options;
	},
};
