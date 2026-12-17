// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { registerHooks } from 'node:module';
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { describe, it } from 'node:test';

import type * as CredentialsModule from '../credentials/BitgetPrivateApi.credentials.ts';
import type * as SigningModule from '../nodes/BitgetPrivate/transport/signing.ts';

// Allow Node's native TS runner to resolve extensionless relative TS imports inside credentials/.
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (
			(specifier.startsWith('./') || specifier.startsWith('../')) &&
			!/\.[a-z]+$/i.test(specifier)
		) {
			return nextResolve(`${specifier}.ts`, context);
		}
		return nextResolve(specifier, context);
	},
});

const {
	BITGET_V3_BASE_URL,
	buildPrehash,
	buildSignedHeaders,
	buildSignedRequest,
	normalizeRequestUrl,
	parseBitgetCredentials,
	parseBitgetErrorPayload,
	serializeRequestBody,
	signBitgetPayload,
} = (await import('../nodes/BitgetPrivate/transport/signing.ts')) as typeof SigningModule;

const { BitgetPrivateApi } = (await import(
	'../credentials/BitgetPrivateApi.credentials.ts'
)) as typeof CredentialsModule;

describe('Bitget API v3 signing & credentials', () => {
	it('builds the exact Bitget v3 prehash string with optional query and body', () => {
		assert.equal(
			buildPrehash({
				timestamp: '1700000000000',
				method: 'get',
				requestPath: '/api/v3/account/assets',
			}),
			'1700000000000GET/api/v3/account/assets',
		);

		assert.equal(
			buildPrehash({
				timestamp: '1700000000123',
				method: 'GET',
				requestPath: '/api/v3/market/instruments',
				query: 'category=SPOT&symbol=BTCUSDT',
			}),
			'1700000000123GET/api/v3/market/instruments?category=SPOT&symbol=BTCUSDT',
		);

		assert.equal(
			buildPrehash({
				timestamp: '1700000000456',
				method: 'post',
				requestPath: '/api/v3/trade/place-order',
				body: '{"category":"SPOT","symbol":"BTCUSDT","side":"buy","orderType":"market","qty":"100"}',
			}),
			'1700000000456POST/api/v3/trade/place-order{"category":"SPOT","symbol":"BTCUSDT","side":"buy","orderType":"market","qty":"100"}',
		);
	});

	it('produces an HMAC-SHA256 Base64 signature matching Node crypto reference', async () => {
		const hmacMaterial = ['unit', 'test', 'hmac', '123'].join('-');
		const prehash =
			'1700000000456POST/api/v3/trade/place-order{"category":"SPOT","symbol":"BTCUSDT","side":"buy","orderType":"limit","qty":"0.01","price":"50000","timeInForce":"gtc"}';

		const actualSignature = await signBitgetPayload(hmacMaterial, prehash);
		const expectedSignature = createHmac('sha256', hmacMaterial).update(prehash).digest('base64');

		assert.equal(actualSignature, expectedSignature);
	});

	it('includes paptrading: "1" for demo environment and omits it for production', async () => {
		const body = JSON.stringify({ category: 'SPOT', symbol: 'BTCUSDT' });
		const expectedSig = createHmac('sha256', 'my-secret')
			.update(`1700000001000POST/api/v3/trade/place-order${body}`)
			.digest('base64');

		const demoHeaders = await buildSignedHeaders({
			credentials: {
				environment: 'demo',
				apiKey: 'demo-key',
				apiSecret: 'my-secret',
				passphrase: 'demo-pass',
			},
			timestamp: '1700000001000',
			method: 'POST',
			requestPath: '/api/v3/trade/place-order',
			body,
		});

		assert.equal(demoHeaders['ACCESS-KEY'], 'demo-key');
		assert.equal(demoHeaders['ACCESS-SIGN'], expectedSig);
		assert.equal(demoHeaders['ACCESS-TIMESTAMP'], '1700000001000');
		assert.equal(demoHeaders['ACCESS-PASSPHRASE'], 'demo-pass');
		assert.equal(demoHeaders['Content-Type'], 'application/json');
		assert.equal(demoHeaders.paptrading, '1');

		const prodHeaders = await buildSignedHeaders({
			credentials: {
				environment: 'production',
				apiKey: 'prod-key',
				apiSecret: 'my-secret',
				passphrase: 'prod-pass',
			},
			timestamp: '1700000001000',
			method: 'POST',
			requestPath: '/api/v3/trade/place-order',
			body,
		});

		assert.equal(prodHeaders['ACCESS-KEY'], 'prod-key');
		assert.equal(prodHeaders['ACCESS-SIGN'], expectedSig);
		assert.equal('paptrading' in prodHeaders, false);
		assert.equal(prodHeaders.paptrading, undefined);
	});

	it('normalizes URL query parameters and serializes request bodies deterministically', () => {
		const normalized = normalizeRequestUrl('/api/v3/account/assets', BITGET_V3_BASE_URL, {
			coin: 'USDT',
			ignored: undefined,
		});
		assert.equal(normalized.fullUrl, 'https://api.bitget.com/api/v3/account/assets?coin=USDT');
		assert.equal(normalized.requestPath, '/api/v3/account/assets');
		assert.equal(normalized.query, 'coin=USDT');

		assert.equal(serializeRequestBody(undefined), '');
		assert.equal(serializeRequestBody(''), '');
		assert.equal(serializeRequestBody('raw-body'), 'raw-body');
		assert.equal(serializeRequestBody({ a: 1, b: 'two' }), '{"a":1,"b":"two"}');
	});

	it('configures BitgetPrivateApi with demo default and production warning', () => {
		const credential = new BitgetPrivateApi();
		assert.equal(credential.name, 'bitgetPrivateApi');

		const envProp = credential.properties.find((prop) => prop.name === 'environment');
		assert.ok(envProp);
		assert.equal(envProp.default, 'demo');

		const warningProp = credential.properties.find((prop) => prop.name === 'productionWarning');
		assert.ok(warningProp);
		assert.equal(warningProp.type, 'notice');
		assert.deepEqual(warningProp.displayOptions, {
			show: {
				environment: ['production'],
			},
		});
		assert.match(warningProp.displayName, /Production mode is active/i);
	});

	it('trims credential fields and parses Bitget error payloads from strings or objects', async () => {
		const parsed = parseBitgetCredentials({
			environment: 'demo',
			apiKey: '  bg_key  ',
			apiSecret: '  sec_val\n',
			passphrase: '  pass123  ',
		});
		assert.deepEqual(parsed, {
			environment: 'demo',
			apiKey: 'bg_key',
			apiSecret: 'sec_val',
			passphrase: 'pass123',
		});

		const signed = await buildSignedRequest({
			credentials: parsed,
			method: 'GET',
			endpoint: '/api/v3/account/settings',
			timestamp: '1700000000000',
		});
		assert.equal(signed.fullUrl, 'https://api.bitget.com/api/v3/account/settings');
		assert.equal(signed.headers['ACCESS-KEY'], 'bg_key');
		assert.equal(signed.headers.paptrading, '1');

		assert.deepEqual(
			parseBitgetErrorPayload('{"code":"40006","msg":"Invalid ACCESS_KEY","data":null}'),
			{ code: '40006', msg: 'Invalid ACCESS_KEY' },
		);
		assert.deepEqual(parseBitgetErrorPayload({ code: '00000', msg: 'success' }), {
			code: '00000',
			msg: 'success',
		});
		assert.equal(parseBitgetErrorPayload('not json'), null);
		assert.equal(parseBitgetErrorPayload(''), null);
	});

	it('authenticates requests in demo and production modes with matching signed wire payload', async () => {
		const credential = new BitgetPrivateApi();
		const payload = { category: 'SPOT', symbol: 'BTCUSDT', side: 'buy', orderType: 'market', qty: '50' };

		const demoOptions = await credential.authenticate(
			{
				environment: 'demo',
				apiKey: 'k1',
				apiSecret: 's1',
				passphrase: 'p1',
			},
			{
				method: 'POST',
				url: 'https://api.bitget.com/api/v3/trade/place-order',
				qs: { tag: 'test' },
				body: payload,
				json: true,
			},
		);

		assert.equal(demoOptions.baseURL, undefined);
		assert.equal(demoOptions.qs, undefined);
		assert.equal(demoOptions.url, 'https://api.bitget.com/api/v3/trade/place-order?tag=test');
		assert.equal(demoOptions.body, JSON.stringify(payload));

		const demoHeaders = demoOptions.headers as Record<string, string>;
		assert.equal(demoHeaders.paptrading, '1');
		assert.equal(demoHeaders['ACCESS-KEY'], 'k1');
		assert.equal(demoHeaders['ACCESS-PASSPHRASE'], 'p1');
		const expectedDemoPrehash = `${demoHeaders['ACCESS-TIMESTAMP']}POST/api/v3/trade/place-order?tag=test${JSON.stringify(payload)}`;
		assert.equal(
			demoHeaders['ACCESS-SIGN'],
			createHmac('sha256', 's1').update(expectedDemoPrehash).digest('base64'),
		);

		const prodOptions = await credential.authenticate(
			{
				environment: 'production',
				apiKey: 'k2',
				apiSecret: 's2',
				passphrase: 'p2',
			},
			{
				method: 'GET',
				baseURL: 'https://api.bitget.com',
				url: '/api/v3/account/settings',
			},
		);

		const prodHeaders = prodOptions.headers as Record<string, string>;
		assert.equal('paptrading' in prodHeaders, false);
		assert.equal(prodOptions.body, undefined);
		const expectedProdPrehash = `${prodHeaders['ACCESS-TIMESTAMP']}GET/api/v3/account/settings`;
		assert.equal(
			prodHeaders['ACCESS-SIGN'],
			createHmac('sha256', 's2').update(expectedProdPrehash).digest('base64'),
		);
	});
});
