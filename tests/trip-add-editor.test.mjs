import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { runEditorHelper } from '../scripts/trip-add-editor.mjs';

const settings = {
  tripId: 'test-trip', origin: 'https://fixture.supabase.co',
  publicKey: 'sb_publishable_fixture', editorEmail: 'editor@example.test'
};
const token = 'header.payload.signature';

function fakeChild(code, verify, response = token) {
  return (...args) => {
    verify(...args);
    const child = new EventEmitter();
    if (Array.isArray(args[2].stdio)) child.stdout = new PassThrough();
    queueMicrotask(() => {
      child.stdout?.end(response);
      child.emit('close', code);
    });
    return child;
  };
}

test('connection uses the console while login captures the token in a private pipe', async () => {
  for (const mode of ['Connect', 'Token']) {
    const result = await runEditorHelper(settings, mode, {
      platform: 'win32',
      launch: fakeChild(0, (exe, args, options) => {
        assert.match(exe, /powershell\.exe$/i);
        assert.equal(args[args.indexOf('-ProjectUrl') + 1], settings.origin);
        assert.equal(args[args.indexOf('-Mode') + 1], mode);
        assert.ok(!args.includes(token));
        assert.deepEqual(options.stdio, mode === 'Connect' ? 'inherit' : ['ignore', 'pipe', 'ignore']);
      })
    });
    assert.equal(result, mode === 'Connect' ? undefined : token);
  }
});

test('missing credentials, identity, auth, role and network failures remain distinct and redact output', async () => {
  for (const [code, match] of [
    [11, /증명이 없습니다/], [12, /계정에서 열 수 없습니다/], [13, /만료/], [14, /편집 권한/], [15, /네트워크/],
    [18, /로그인 시도가 너무 많습니다/], [19, /추가 인증/], [20, /이메일 인증/], [21, /비밀번호/]
  ]) {
    await assert.rejects(runEditorHelper(settings, 'Token', {
      platform: 'win32', launch: fakeChild(code, () => {})
    }), error => match.test(error.message) && !error.message.includes(token));
  }
  await assert.rejects(runEditorHelper(settings, 'Token', {
    platform: 'win32', launch: fakeChild(0, () => {}, 'unexpected secret')
  }), error => /세션을 확인할 수 없습니다/.test(error.message) && !error.message.includes('unexpected secret'));
  await assert.rejects(runEditorHelper(settings, 'Token', { platform: 'linux' }), /Windows PC/);
});
