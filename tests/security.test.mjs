import assert from 'node:assert/strict';
import test from 'node:test';
import { checkAuth, hasPrivateKey } from '../scripts/check-security.mjs';
import { loadFactory } from './helpers/factories.mjs';

const config = { url: 'https://abcdefghijklmnopqrst.supabase.co', publishableKey: 'sb_publishable_fixture' };
const secure = { disable_signup: true, mailer_autoconfirm: false, external: { email: true, anonymous_users: false } };

test('recognize private Supabase keys without flagging publishable keys or public JWTs', () => {
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const jwt = role => [encode({alg:'HS256'}), encode({role}), 'fixture'].join('.');
  assert.equal(hasPrivateKey('sb_secret_' + 'a'.repeat(32)), true);
  assert.equal(hasPrivateKey('sbp_' + 'b'.repeat(40)), true);
  assert.equal(hasPrivateKey('prefix ' + jwt('service_role') + ' suffix'), true);
  assert.equal(hasPrivateKey(config.publishableKey + ' ' + jwt('anon')), false);
  assert.equal(hasPrivateKey('SUPABASE_SERVICE_ROLE_KEY=\n' + jwt('authenticated')), false);
});

test('read only public Auth settings without following redirects or exposing credentials', async () => {
  let calls = 0;
  await checkAuth(config, async (url, options) => {
    calls++;
    assert.equal(url, config.url + '/auth/v1/settings');
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.body, undefined);
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(options.headers, { apikey: config.publishableKey, Accept: 'application/json' });
    return Response.json(secure);
  });
  for (const bad of [{url: 'https://example.com'}, {url: config.url + '/other'}, {publishableKey: 'private'}]) {
    await assert.rejects(checkAuth({...config, ...bad}, () => calls++), /publishable key/);
  }
  assert.equal(calls, 1);
});

test('sign-up, confirmation and login changes or missing settings cannot pass silently', async () => {
  for (const [changes, error] of [
    [{ disable_signup: false }, /disable_signup/], [{ disable_signup: 'true' }, /disable_signup/],
    [{ mailer_autoconfirm: true }, /mailer_autoconfirm/], [{ mailer_autoconfirm: undefined }, /mailer_autoconfirm/],
    [{ external: {email: false} }, /Email login/], [{ external: {email: true, anonymous_users: true} }, /anonymous/],
    [{ external: {email: true} }, /anonymous/]
  ]) {
    await assert.rejects(checkAuth(config, () => Response.json({...secure, ...changes})), error);
  }
  for (const fetchImpl of [
    () => Response.json(secure, {status: 503}), () => new Response('sensitive response'),
    () => { throw new Error('sensitive network error'); }
  ]) {
    await assert.rejects(checkAuth(config, fetchImpl),
      error => /Could not verify/.test(error.message) && !error.message.includes('sensitive'));
  }
});

test('login messages distinguish credentials, throttling, verification and outages without echoing server text', async () => {
  for (const [status, code, expected] of [
    [400, 'invalid_credentials', /비밀번호/], [429, undefined, /너무 많습니다/],
    [400, 'over_request_rate_limit', /너무 많습니다/], [400, 'email_not_confirmed', /이메일 인증/],
    [400, 'captcha_failed', /추가 인증/], [403, 'insufficient_aal', /추가 인증/],
    [503, undefined, /로그인 서버/], [400, 'unrecognized', /로그인하지 못했습니다/]
  ]) {
    const nodes = {};
    const $ = selector => nodes[selector] ??= { value: 'fixture' };
    const error = { status, code, message: 'sensitive' };
    const client = { auth: { signInWithPassword: async () => ({error}) } };
    loadFactory('editing', { $, client }).bindAuthentication();
    await $('#authForm').onsubmit({ preventDefault() {} });
    assert.match($('#authError').textContent, expected);
    assert.doesNotMatch($('#authError').textContent, /sensitive/);
    assert.equal($('#authSubmit').disabled, false);
  }
});
