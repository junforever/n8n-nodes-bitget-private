import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import * as futures from './actions/futures';
import { router } from './actions/router';
import * as spot from './actions/spot';
import { credentialTest } from './methods/credentialTest';
import { loadOptions } from './methods/loadOptions';

export class BitgetPrivate implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Bitget Private',
		name: 'bitgetPrivate',
		icon: { light: 'file:bitget.svg', dark: 'file:bitget.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Open and close Spot and Futures positions via Bitget API v3 (UTA)',
		defaults: {
			name: 'Bitget Private',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'bitgetPrivateApi',
				required: true,
				testedBy: 'bitgetPrivateApiTest',
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						// eslint-disable-next-line n8n-nodes-base/node-param-resource-with-plural-option -- 'Futures' is a financial market category name, not a plural count
						name: 'Futures',
						value: 'futures',
					},
					{
						name: 'Spot',
						value: 'spot',
					},
				],
				default: 'spot',
			},
			...spot.description,
			...futures.description,
		],
	};

	methods = {
		loadOptions,
		credentialTest,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		return router.call(this);
	}
}
