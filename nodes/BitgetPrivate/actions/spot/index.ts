import type { INodeProperties } from 'n8n-workflow';

import type { OperationHandler } from '../shared/orderFields';
import * as openOrder from './openOrder.operation';
import * as sellAsset from './sellAsset.operation';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['spot'],
			},
		},
		options: [
			{
				name: 'Open Order',
				value: 'openOrder',
				action: 'Open a spot order',
				description: 'Place a Spot buy order with optional Limit Take Profit and Stop Loss',
			},
			{
				name: 'Sell Asset',
				value: 'sellAsset',
				action: 'Sell a spot asset',
				description: 'Sell a held Spot asset for USDT or USDC via Bitget API v3',
			},
		],
		default: 'openOrder',
	},
	...openOrder.description,
	...sellAsset.description,
];

export const operations: Record<string, OperationHandler> = {
	openOrder: openOrder.execute,
	sellAsset: sellAsset.execute,
};
