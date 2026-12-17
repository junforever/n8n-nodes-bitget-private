import type {
	IAuthenticate,
	ICredentialType,
	IDataObject,
	IHttpRequestOptions,
	INodeProperties,
} from 'n8n-workflow';

import {
	BITGET_V3_BASE_URL,
	buildSignedRequest,
	parseBitgetCredentials,
} from '../nodes/BitgetPrivate/transport/signing';

export class BitgetPrivateApi implements ICredentialType {
	name = 'bitgetPrivateApi';

	displayName = 'Bitget Private API';

	documentationUrl = 'https://www.bitget.com/api-doc/uta/intro';

	icon = {
		light: 'file:../nodes/BitgetPrivate/bitget.svg',
		dark: 'file:../nodes/BitgetPrivate/bitget.dark.svg',
	} as const;

	properties: INodeProperties[] = [
		{
			displayName: 'Environment',
			name: 'environment',
			type: 'options',
			default: 'demo',
			options: [
				{
					name: 'Demo Trading (Simulation)',
					value: 'demo',
				},
				{
					name: 'Production (Real Money)',
					value: 'production',
				},
			],
			description: 'Select whether requests target Bitget Demo Trading or live Production funds',
		},
		{
			displayName:
				'Warning: Production mode is active. Orders placed with these credentials will execute with real funds, not a simulation.',
			name: 'productionWarning',
			type: 'notice',
			default: '',
			displayOptions: {
				show: {
					environment: ['production'],
				},
			},
		},
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: {
				password: true,
			},
			required: true,
			default: '',
		},
		{
			displayName: 'API Secret',
			name: 'apiSecret',
			type: 'string',
			typeOptions: {
				password: true,
			},
			required: true,
			default: '',
		},
		{
			displayName: 'Passphrase',
			name: 'passphrase',
			type: 'string',
			typeOptions: {
				password: true,
			},
			required: true,
			default: '',
		},
	];

	authenticate: IAuthenticate = async (credentials, requestOptions): Promise<IHttpRequestOptions> => {
		const parsedCredentials = parseBitgetCredentials(credentials as Record<string, unknown>);
		const method = (requestOptions.method ?? 'GET').toUpperCase();
		const baseUrl = requestOptions.baseURL || BITGET_V3_BASE_URL;

		const signed = await buildSignedRequest({
			credentials: parsedCredentials,
			method,
			endpoint: requestOptions.url,
			baseUrl,
			qs: requestOptions.qs as Record<string, unknown> | undefined,
			body: requestOptions.body,
		});

		return {
			...requestOptions,
			baseURL: undefined,
			url: signed.fullUrl,
			qs: undefined,
			body: signed.bodyString || undefined,
			headers: {
				...(requestOptions.headers as IDataObject | undefined),
				...signed.headers,
			},
		};
	};
}
