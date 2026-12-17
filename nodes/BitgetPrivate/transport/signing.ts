export const BITGET_V3_BASE_URL = 'https://api.bitget.com';

export type BitgetEnvironment = 'demo' | 'production';

export interface BitgetCredentialsInput {
	environment: BitgetEnvironment;
	apiKey: string;
	apiSecret: string;
	passphrase: string;
}

export interface BitgetSignedHeaders {
	'ACCESS-KEY': string;
	'ACCESS-SIGN': string;
	'ACCESS-TIMESTAMP': string;
	'ACCESS-PASSPHRASE': string;
	'Content-Type': 'application/json';
	paptrading?: '1';
}

export interface PrehashParams {
	timestamp: string;
	method: string;
	requestPath: string;
	query?: string;
	body?: string;
}

export interface NormalizedBitgetUrl {
	fullUrl: string;
	requestPath: string;
	query: string;
}

export interface SignedBitgetRequest {
	fullUrl: string;
	requestPath: string;
	query: string;
	bodyString: string;
	headers: BitgetSignedHeaders;
}

export interface BitgetErrorPayload {
	code?: string;
	msg?: string;
}

export function parseBitgetCredentials(raw: Record<string, unknown>): BitgetCredentialsInput {
	const environment: BitgetEnvironment = raw.environment === 'production' ? 'production' : 'demo';
	return {
		environment,
		apiKey: String(raw.apiKey ?? '').trim(),
		apiSecret: String(raw.apiSecret ?? '').trim(),
		passphrase: String(raw.passphrase ?? '').trim(),
	};
}

export function parseBitgetErrorPayload(rawBody: unknown): BitgetErrorPayload | null {
	let parsed: unknown = rawBody;
	if (typeof parsed === 'string') {
		const trimmed = parsed.trim();
		if (!trimmed) {
			return null;
		}
		try {
			parsed = JSON.parse(trimmed);
		} catch {
			return null;
		}
	}

	if (!parsed || typeof parsed !== 'object') {
		return null;
	}

	const record = parsed as Record<string, unknown>;
	const code =
		typeof record.code === 'string' || typeof record.code === 'number'
			? String(record.code)
			: undefined;
	const msg = typeof record.msg === 'string' ? record.msg : undefined;

	if (code === undefined && msg === undefined) {
		return null;
	}

	return { code, msg };
}

interface SubtleCryptoLike {
	importKey(
		format: 'raw',
		keyData: Uint8Array,
		algorithm: { name: 'HMAC'; hash: 'SHA-256' },
		extractable: false,
		keyUsages: ['sign'],
	): Promise<unknown>;
	sign(algorithm: 'HMAC', key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
}

declare const crypto: { subtle?: SubtleCryptoLike } | undefined;

function getSubtleCrypto(): SubtleCryptoLike {
	const subtle = typeof crypto !== 'undefined' ? crypto?.subtle : undefined;
	if (!subtle) {
		throw new Error('Web Crypto API (crypto.subtle) is unavailable in this runtime.');
	}
	return subtle;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
	const bytes = new Uint8Array(buffer);
	let binary = '';
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary);
}

export function buildPrehash(params: PrehashParams): string {
	const method = params.method.toUpperCase();
	const querySuffix = params.query ? `?${params.query}` : '';
	const bodyString = params.body ?? '';
	return `${params.timestamp}${method}${params.requestPath}${querySuffix}${bodyString}`;
}

export async function signBitgetPayload(secret: string, prehash: string): Promise<string> {
	const subtle = getSubtleCrypto();
	const encoder = new TextEncoder();
	const key = await subtle.importKey(
		'raw',
		encoder.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign'],
	);
	const signature = await subtle.sign('HMAC', key, encoder.encode(prehash));
	return arrayBufferToBase64(signature);
}

export async function buildSignedHeaders(params: {
	credentials: BitgetCredentialsInput;
	timestamp: string;
	method: string;
	requestPath: string;
	query?: string;
	body?: string;
}): Promise<BitgetSignedHeaders> {
	const apiKey = params.credentials.apiKey.trim();
	const apiSecret = params.credentials.apiSecret.trim();
	const passphrase = params.credentials.passphrase.trim();

	const prehash = buildPrehash({
		timestamp: params.timestamp,
		method: params.method,
		requestPath: params.requestPath,
		query: params.query,
		body: params.body,
	});
	const signature = await signBitgetPayload(apiSecret, prehash);

	const headers: BitgetSignedHeaders = {
		'ACCESS-KEY': apiKey,
		'ACCESS-SIGN': signature,
		'ACCESS-TIMESTAMP': params.timestamp,
		'ACCESS-PASSPHRASE': passphrase,
		'Content-Type': 'application/json',
	};

	if (params.credentials.environment === 'demo') {
		headers.paptrading = '1';
	}

	return headers;
}

export async function buildSignedRequest(params: {
	credentials: BitgetCredentialsInput;
	method: string;
	endpoint: string;
	baseUrl?: string;
	qs?: Record<string, unknown>;
	body?: unknown;
	timestamp?: string;
}): Promise<SignedBitgetRequest> {
	const method = params.method.toUpperCase();
	const { fullUrl, requestPath, query } = normalizeRequestUrl(
		params.endpoint,
		params.baseUrl || BITGET_V3_BASE_URL,
		params.qs,
	);
	const bodyString = serializeRequestBody(params.body);
	const timestamp = params.timestamp ?? Date.now().toString();

	const headers = await buildSignedHeaders({
		credentials: params.credentials,
		timestamp,
		method,
		requestPath,
		query,
		body: bodyString,
	});

	return {
		fullUrl,
		requestPath,
		query,
		bodyString,
		headers,
	};
}

export function serializeRequestBody(body: unknown): string {
	if (body === undefined || body === null || body === '') {
		return '';
	}
	if (typeof body === 'string') {
		return body;
	}
	return JSON.stringify(body);
}

export function normalizeRequestUrl(
	rawUrl: string,
	baseUrl: string = BITGET_V3_BASE_URL,
	qs?: Record<string, unknown>,
): NormalizedBitgetUrl {
	const parsedUrl = new URL(rawUrl, baseUrl);

	if (qs) {
		for (const [key, value] of Object.entries(qs)) {
			if (value === undefined || value === null) {
				continue;
			}
			if (Array.isArray(value)) {
				for (const item of value) {
					if (item !== undefined && item !== null) {
						parsedUrl.searchParams.append(key, String(item));
					}
				}
			} else {
				parsedUrl.searchParams.append(key, String(value));
			}
		}
	}

	const query = parsedUrl.searchParams.toString();
	return {
		fullUrl: parsedUrl.toString(),
		requestPath: parsedUrl.pathname,
		query,
	};
}
