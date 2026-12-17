import type {
	ICredentialsDecrypted,
	ICredentialTestFunctions,
	INodeCredentialTestResult,
} from 'n8n-workflow';

import {
	buildSignedRequest,
	parseBitgetCredentials,
	parseBitgetErrorPayload,
} from '../transport/signing';

interface FetchResponseLike {
	status: number;
	text(): Promise<string>;
}

declare const fetch: (
	input: string,
	init?: {
		method?: string;
		headers?: Record<string, string>;
	},
) => Promise<FetchResponseLike>;

export const credentialTest = {
	async bitgetPrivateApiTest(
		this: ICredentialTestFunctions,
		credential: ICredentialsDecrypted,
	): Promise<INodeCredentialTestResult> {
		const rawData = (credential.data ?? {}) as Record<string, unknown>;
		const parsedCredentials = parseBitgetCredentials(rawData);

		if (
			!parsedCredentials.apiKey ||
			!parsedCredentials.apiSecret ||
			!parsedCredentials.passphrase
		) {
			return {
				status: 'Error',
				message: 'API Key, API Secret, and Passphrase are required.',
			};
		}

		const envLabel =
			parsedCredentials.environment === 'demo' ? 'Demo Trading' : 'Production';

		const signed = await buildSignedRequest({
			credentials: parsedCredentials,
			method: 'GET',
			endpoint: '/api/v3/account/settings',
		});

		try {
			const headers: Record<string, string> = {
				'ACCESS-KEY': signed.headers['ACCESS-KEY'],
				'ACCESS-SIGN': signed.headers['ACCESS-SIGN'],
				'ACCESS-TIMESTAMP': signed.headers['ACCESS-TIMESTAMP'],
				'ACCESS-PASSPHRASE': signed.headers['ACCESS-PASSPHRASE'],
				'Content-Type': signed.headers['Content-Type'],
			};
			if (signed.headers.paptrading) {
				headers.paptrading = signed.headers.paptrading;
			}

			const response = await fetch(signed.fullUrl, {
				method: 'GET',
				headers,
			});

			const statusCode = response.status;
			const rawText = await response.text();
			const payload = parseBitgetErrorPayload(rawText);

			if (payload?.code === '00000') {
				return {
					status: 'OK',
					message: `Connected to Bitget API v3 (${envLabel}).`,
				};
			}

			if (payload) {
				const codeText = payload.code ?? 'unknown';
				const msgText = payload.msg ?? 'Unexpected Bitget error';
				return {
					status: 'Error',
					message: `Bitget API error ${codeText}: ${msgText} (HTTP ${statusCode}, ${envLabel})`,
				};
			}

			return {
				status: 'Error',
				message: `Unexpected response from Bitget API (HTTP ${statusCode}, ${envLabel})${rawText ? `: ${rawText.slice(0, 200)}` : ''}`,
			};
		} catch (error) {
			const fallbackMessage = error instanceof Error ? error.message : String(error);
			return {
				status: 'Error',
				message: `Connection failed (${envLabel}): ${fallbackMessage}`,
			};
		}
	},
};
