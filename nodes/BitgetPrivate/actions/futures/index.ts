import type { INodeProperties } from 'n8n-workflow';

import type { OperationHandler } from '../shared/orderFields';
import * as closePosition from './closePosition.operation';
import * as openOrder from './openOrder.operation';

export const description: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['futures'],
			},
		},
		options: [
			{
				name: 'Close Position',
				value: 'closePosition',
				action: 'Close a futures position',
				description:
					'Close an open Isolated Futures Long or Short position via Bitget API v3',
			},
			{
				name: 'Open Order',
				value: 'openOrder',
				action: 'Open a futures order',
				description:
					'Place an Isolated Futures Long or Short order with optional Limit Take Profit and Stop Loss',
			},
		],
		default: 'openOrder',
	},
	...openOrder.description,
	...closePosition.description,
];

export const operations: Record<string, OperationHandler> = {
	closePosition: closePosition.execute,
	openOrder: openOrder.execute,
};
