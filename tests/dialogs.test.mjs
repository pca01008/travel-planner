import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadFactory } from './helpers/factories.mjs';

function createFakeEnvironment({ initialState = null, throwOnPush = false } = {}) {
  class FakeHTMLElement {
    constructor(tagName, id = '', attrs = {}) {
      this.tagName = tagName.toUpperCase();
      this.id = id;
      this._attrs = new Map(Object.entries(attrs));
      this._hidden = false;
      this.tabIndex = -1;
      this.isConnected = true;
      this.children = [];
      this.parentElement = null;
      this.textContent = '';
      this.value = '';
      this.placeholder = '';
      this.className = '';
      this.onclick = null;
      this.dataset = {};
      this.classList = {
        _set: new Set(),
        toggle(name, force) {
          const on = force === undefined ? !this._set.has(name) : Boolean(force);
          if (on) this._set.add(name); else this._set.delete(name);
          return on;
        },
        contains(name) { return this._set.has(name); }
      };
    }
    get hidden() { return this._hidden; }
    set hidden(value) {
      const next = Boolean(value);
      if (this._hidden === next) return;
      this._hidden = next;
      notifyAttributeMutation(this, 'hidden');
    }
    get inert() { return this._attrs.has('inert'); }
    set inert(value) {
      if (value) this._attrs.set('inert', '');
      else this._attrs.delete('inert');
    }
    getAttribute(name) { return this._attrs.has(name) ? this._attrs.get(name) : null; }
    setAttribute(name, value) { this._attrs.set(name, String(value)); }
    removeAttribute(name) { this._attrs.delete(name); }
    hasAttribute(name) { return this._attrs.has(name); }
    appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
    get innerHTML() { return ''; }
    set innerHTML(_v) { this.children = []; }
    closest(selector) {
      if (selector === '[role="dialog"]' && this.getAttribute('role') === 'dialog') return this;
      if (this.parentElement) return this.parentElement.closest(selector);
      return null;
    }
    contains(target) {
      if (!target) return false;
      if (target === this) return true;
      return this.children.some(child => child.contains(target));
    }
    querySelectorAll(selector) {
      const results = [];
      const visit = node => {
        for (const child of node.children) {
          if (matchesSelector(child, selector)) results.push(child);
          visit(child);
        }
      };
      visit(this);
      return results;
    }
    matches(selector) { return matchesSelector(this, selector); }
    getClientRects() { return this.hidden ? [] : [{ width: 10, height: 10 }]; }
    focus() { documentObj.activeElement = this; }
    click() { if (typeof this.onclick === 'function') this.onclick(); }
  }

  function matchesSelector(el, selector) {
    return selector.split(',').some(part => {
      const s = part.trim();
      if (s === ':disabled') return Boolean(el.disabled);
      if (s === '[inert]') return el.inert;
      if (s === '[role="dialog"]') return el.getAttribute('role') === 'dialog';
      if (s === 'button') return el.tagName === 'BUTTON';
      if (s === '[tabindex]') return el.hasAttribute('tabindex');
      return false;
    });
  }

  const observers = [];
  let pendingRecords = [];
  function notifyAttributeMutation(target, attributeName) {
    pendingRecords.push({ type: 'attributes', target, attributeName });
  }
  function flushMutations() {
    if (!pendingRecords.length) return;
    const records = pendingRecords.splice(0);
    for (const obs of observers) {
      const matched = records.filter(r => obs.targets.has(r.target));
      if (matched.length) obs.callback(matched);
    }
  }
  class FakeMutationObserver {
    constructor(callback) { this.callback = callback; this.targets = new Set(); observers.push(this); }
    observe(target) { this.targets.add(target); }
    disconnect() { this.targets.clear(); }
  }

  const body = new FakeHTMLElement('body');
  const main = new FakeHTMLElement('main');
  body.appendChild(main);

  const elements = new Map();
  const register = (el) => { if (el.id) elements.set('#' + el.id, el); return el; };

  function makeDialog(id, closeBtnId, onClose) {
    const dialog = register(new FakeHTMLElement('section', id, { role: 'dialog' }));
    dialog._hidden = true;
    const closeBtn = register(new FakeHTMLElement('button', closeBtnId));
    closeBtn.tabIndex = 0;
    closeBtn.onclick = onClose || (() => { dialog.hidden = true; });
    dialog.appendChild(closeBtn);
    body.appendChild(dialog);
    return { dialog, closeBtn };
  }

  const photoTrigger = register(new FakeHTMLElement('button', 'photoTrigger'));
  photoTrigger.tabIndex = 0;
  main.appendChild(photoTrigger);

  const timetableTrigger = register(new FakeHTMLElement('button', 'timetableTrigger'));
  timetableTrigger.tabIndex = 0;
  main.appendChild(timetableTrigger);

  const { dialog: photoViewer, closeBtn: photoViewerClose } = makeDialog('photoViewer', 'photoViewerClose');
  const { dialog: timetableDetail, closeBtn: timetableDetailClose } = makeDialog('timetableDetail', 'timetableDetailClose');
  const timetablePhotoTrigger = register(new FakeHTMLElement('button', 'timetablePhotoTrigger'));
  timetablePhotoTrigger.tabIndex = 0;
  timetableDetail.appendChild(timetablePhotoTrigger);

  const { dialog: versionDialog, closeBtn: closeVersionsBtn } = makeDialog('versionDialog', 'closeVersionsBtn');
  const { dialog: versionCompareDialog, closeBtn: versionCompareClose } = makeDialog('versionCompareDialog', 'versionCompareClose');
  const { dialog: ledgerSettingsDialog, closeBtn: ledgerSettingsClose } = makeDialog('ledgerSettingsDialog', 'ledgerSettingsClose');

  const noticeDialog = register(new FakeHTMLElement('section', 'noticeDialog', { role: 'dialog' }));
  noticeDialog._hidden = true;
  const noticeTitle = register(new FakeHTMLElement('h2', 'noticeTitle'));
  const noticeMessage = register(new FakeHTMLElement('p', 'noticeMessage'));
  const sessionCountdown = register(new FakeHTMLElement('p', 'sessionCountdown'));
  sessionCountdown._hidden = true;
  const noticeField = register(new FakeHTMLElement('label', 'noticeField'));
  noticeField._hidden = true;
  const noticeFieldLabel = register(new FakeHTMLElement('span', 'noticeFieldLabel'));
  const noticeInput = register(new FakeHTMLElement('input', 'noticeInput'));
  const noticeActions = register(new FakeHTMLElement('div', 'noticeActions'));
  [noticeTitle, noticeMessage, sessionCountdown, noticeField, noticeFieldLabel, noticeInput, noticeActions].forEach(el => noticeDialog.appendChild(el));
  body.appendChild(noticeDialog);

  const docListeners = new Map();
  const documentObj = {
    activeElement: photoTrigger,
    createElement: tag => new FakeHTMLElement(tag),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); }
  };

  // Simulated browser session history stack with controllable async popstate queue.
  const entries = [initialState];
  let index = 0;
  const historyCalls = [];
  const pendingPopStates = [];
  const winListeners = new Map();

  function dispatchPopState() {
    for (const fn of [...(winListeners.get('popstate') || [])]) fn({ state: entries[index] });
  }

  let scrollRestoration = 'auto';
  const entryScrollModes = ['auto'];
  const history = {
    get state() { return entries[index]; },
    get length() { return entries.length; },
    get index() { return index; },
    get scrollRestoration() { return scrollRestoration; },
    set scrollRestoration(mode) {
      scrollRestoration = mode;
      entryScrollModes[index] = mode;
    },
    pushState(state, title, url) {
      historyCalls.push({ type: 'pushState', state, title, url, scrollRestorationBefore: entryScrollModes[index] });
      if (throwOnPush) throw new Error('SecurityError');
      entries.splice(index + 1);
      entryScrollModes.splice(index + 1);
      entries.push(state);
      entryScrollModes.push(scrollRestoration);
      index = entries.length - 1;
    },
    replaceState(state, title, url) {
      historyCalls.push({ type: 'replaceState', state, title, url });
      entries[index] = state;
    },
    go(delta) {
      historyCalls.push({ type: 'go', delta });
      const target = index + delta;
      if (target < 0 || target >= entries.length) return;
      pendingPopStates.push(() => {
        index = target;
        scrollRestoration = entryScrollModes[index];
        dispatchPopState();
      });
    },
    back() { this.go(-1); },
    forward() { this.go(1); }
  };

  function flushPopStates() {
    while (pendingPopStates.length) pendingPopStates.shift()();
  }
  function simulateUserBack(steps = 1) {
    const target = index - steps;
    assert.ok(target >= 0, `Cannot navigate back ${steps} step(s) from index ${index}`);
    index = target;
    dispatchPopState();
  }
  function simulateUserForward(steps = 1) {
    const target = index + steps;
    assert.ok(target < entries.length, `Cannot navigate forward ${steps} step(s) from index ${index}`);
    index = target;
    dispatchPopState();
  }

  const win = {
    history,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); }
  };

  const $ = selector => elements.get(selector) || null;
  const $$ = selector => selector === '[role="dialog"]'
    ? [photoViewer, timetableDetail, versionDialog, versionCompareDialog, ledgerSettingsDialog, noticeDialog]
    : [];

  const context = vm.createContext({
    HTMLElement: FakeHTMLElement,
    MutationObserver: FakeMutationObserver,
    CSS: { escape: value => String(value) },
    document: documentObj,
    window: win,
    requestAnimationFrame: fn => fn(),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval
  });

  const dialogs = loadFactory('dialogs', { $, $$, body, win }, context);
  dialogs.initializeDialogAccessibility();

  return {
    dialogs, body, main, documentObj, win, history, entries, historyCalls,
    photoTrigger, timetableTrigger, timetablePhotoTrigger,
    photoViewer, photoViewerClose, timetableDetail, timetableDetailClose,
    versionDialog, closeVersionsBtn, versionCompareDialog, versionCompareClose,
    ledgerSettingsDialog, ledgerSettingsClose, noticeDialog,
    flushMutations, flushPopStates, simulateUserBack, simulateUserForward
  };
}

test('사진 뷰어를 열면 URL 변경 없이 히스토리 1개를 추가하고 뒤로가기로 닫고 포커스를 복구한다', () => {
  const env = createFakeEnvironment({ initialState: { existing: 'keep' } });
  env.photoTrigger.focus();
  env.dialogs.showDialog(env.photoViewer);

  assert.equal(env.photoViewer.hidden, false);
  assert.equal(env.main.inert, true);
  assert.equal(env.history.index, 1);
  assert.equal(env.history.state.existing, 'keep');
  assert.equal(env.history.state.__tripDialog.depth, 1);
  assert.equal(env.historyCalls.at(-1).url, undefined);

  env.simulateUserBack();

  assert.equal(env.photoViewer.hidden, true);
  assert.equal(env.main.inert, false);
  assert.equal(env.documentObj.activeElement, env.photoTrigger);
  assert.equal(env.history.index, 0);
  assert.equal(env.historyCalls.filter(c => c.type === 'go').length, 0);
});

test('UI 닫기 버튼으로 닫으면 추가된 히스토리 엔트리를 1회 정리한다', () => {
  const env = createFakeEnvironment();
  env.dialogs.showDialog(env.photoViewer);
  assert.equal(env.history.index, 1);

  env.dialogs.closeDialog(env.photoViewer);
  assert.equal(env.photoViewer.hidden, true);
  assert.deepEqual(env.historyCalls.filter(c => c.type === 'go'), [{ type: 'go', delta: -1 }]);

  env.flushPopStates();
  assert.equal(env.history.index, 0);
  assert.equal(env.history.state, null);
});

test('중첩 모달(시간표 상세 -> 사진 뷰어)은 뒤로가기 1회당 최상위 모달 1개씩 닫힌다', () => {
  const env = createFakeEnvironment();
  env.timetableTrigger.focus();
  env.dialogs.showDialog(env.timetableDetail);
  assert.equal(env.history.index, 1);
  assert.equal(env.history.state.__tripDialog.depth, 1);

  env.timetablePhotoTrigger.focus();
  env.dialogs.showDialog(env.photoViewer);
  assert.equal(env.history.index, 2);
  assert.equal(env.history.state.__tripDialog.depth, 2);

  env.simulateUserBack();
  assert.equal(env.photoViewer.hidden, true);
  assert.equal(env.timetableDetail.hidden, false);
  assert.equal(env.documentObj.activeElement, env.timetablePhotoTrigger);
  assert.equal(env.history.index, 1);

  env.simulateUserBack();
  assert.equal(env.timetableDetail.hidden, true);
  assert.equal(env.main.inert, false);
  assert.equal(env.documentObj.activeElement, env.timetableTrigger);
  assert.equal(env.history.index, 0);
});

test('중첩 모달 2개를 동시에 숨기면 history.go(-2)로 한 번에 정리한다', () => {
  const env = createFakeEnvironment();
  env.dialogs.showDialog(env.versionDialog);
  env.dialogs.showDialog(env.versionCompareDialog);
  assert.equal(env.history.index, 2);

  env.versionCompareDialog.hidden = true;
  env.versionDialog.hidden = true;
  env.flushMutations();

  assert.deepEqual(env.historyCalls.filter(c => c.type === 'go'), [{ type: 'go', delta: -2 }]);
  env.flushPopStates();
  assert.equal(env.history.index, 0);
});

test('히스토리 2단계를 한 번에 뒤로 점프해도 중첩 모달이 모두 닫힌다', () => {
  const env = createFakeEnvironment();
  env.dialogs.showDialog(env.timetableDetail);
  env.dialogs.showDialog(env.photoViewer);

  env.simulateUserBack(2);

  assert.equal(env.photoViewer.hidden, true);
  assert.equal(env.timetableDetail.hidden, true);
  assert.equal(env.main.inert, false);
  assert.equal(env.history.index, 0);
});

test('UI 닫기 직후 popstate 도착 전에 다른 모달을 빠르게 다시 열어도 레이스 없이 유지된다', () => {
  const env = createFakeEnvironment();
  env.dialogs.showDialog(env.photoViewer);
  assert.equal(env.history.index, 1);

  // UI 닫기 -> 비동기 history.go(-1) 대기 중
  env.dialogs.closeDialog(env.photoViewer);
  assert.equal(env.photoViewer.hidden, true);
  const pushesBeforeReopen = env.historyCalls.filter(c => c.type === 'pushState').length;

  // popstate가 도착하기 전에 즉시 다시 열기
  env.dialogs.showDialog(env.photoViewer);
  assert.equal(env.photoViewer.hidden, false);
  assert.equal(env.historyCalls.filter(c => c.type === 'pushState').length, pushesBeforeReopen);

  // 직전 history.go(-1)의 popstate 도착 -> 뷰어는 유지되고 새 히스토리 1개 푸시
  env.flushPopStates();
  assert.equal(env.photoViewer.hidden, false);
  assert.equal(env.history.index, 1);
  assert.equal(env.history.state.__tripDialog.depth, 1);

  // 이후 뒤로가기로 정상 닫힘
  env.simulateUserBack();
  assert.equal(env.photoViewer.hidden, true);
  assert.equal(env.history.index, 0);
});

test('showChoice가 열려 있는 알림창을 교체할 때 불필요한 history.go 호출이 발생하지 않는다', async () => {
  const env = createFakeEnvironment();
  const first = env.dialogs.showChoice({ title: '첫 번째', message: 'A', choices: [{ label: '확인', value: 'ok' }] });
  assert.equal(env.history.index, 1);

  const second = env.dialogs.showChoice({ title: '두 번째', message: 'B', choices: [{ label: '확인', value: 'ok' }] });
  assert.equal(await first, 'replaced');
  assert.equal(env.noticeDialog.hidden, false);
  assert.equal(env.history.index, 1);
  assert.equal(env.historyCalls.filter(c => c.type === 'go').length, 0);

  env.simulateUserBack();
  assert.equal(await second, 'cancel');
  assert.equal(env.noticeDialog.hidden, true);
  assert.equal(env.history.index, 0);
});

test('뒤로가기 중 비교 모달이 목록 모달로 전환되어도 새 모달이 즉시 닫히지 않고 유지된다', () => {
  const env = createFakeEnvironment();
  env.versionCompareClose.onclick = () => {
    env.versionCompareDialog.hidden = true;
    env.dialogs.showDialog(env.versionDialog);
  };
  env.dialogs.showDialog(env.versionCompareDialog);
  assert.equal(env.history.index, 1);

  env.simulateUserBack();
  assert.equal(env.versionCompareDialog.hidden, true);
  assert.equal(env.versionDialog.hidden, false);
  assert.equal(env.history.index, 1);

  env.simulateUserBack();
  assert.equal(env.versionDialog.hidden, true);
  assert.equal(env.history.index, 0);
});

test('비동기 닫기 핸들러(가계부 설정 등)에서도 뒤로가기가 중복 이동 없이 닫힌다', async () => {
  const env = createFakeEnvironment();
  env.ledgerSettingsClose.onclick = () => {
    Promise.resolve().then(() => {
      env.ledgerSettingsDialog.hidden = true;
      env.flushMutations();
    });
  };
  env.dialogs.showDialog(env.ledgerSettingsDialog);
  assert.equal(env.history.index, 1);

  env.simulateUserBack();
  await Promise.resolve();
  assert.equal(env.ledgerSettingsDialog.hidden, true);
  assert.equal(env.history.index, 0);
  assert.equal(env.historyCalls.filter(c => c.type === 'go').length, 0);
});

test('초기화 시 이전 세션의 잔류 모달 히스토리 키를 정리하고 기존 상태는 보존한다', () => {
  const env = createFakeEnvironment({
    initialState: { kept: 42, __tripDialog: { session: 'stale-session', depth: 1 } }
  });
  assert.deepEqual({ ...env.history.state }, { kept: 42 });
});

test('뒤로가기 후 앞으로가기로 이전 모달 히스토리에 들어가도 모달을 다시 열지 않는다', () => {
  const env = createFakeEnvironment();
  env.dialogs.showDialog(env.photoViewer);
  env.simulateUserBack();
  assert.equal(env.photoViewer.hidden, true);

  env.simulateUserForward();
  assert.equal(env.photoViewer.hidden, true);
  assert.equal(env.history.state, null);
});

test('dispose 시에는 열린 모달이 있어도 history.go를 호출하지 않고 리스너만 해제한다', () => {
  const env = createFakeEnvironment();
  env.dialogs.showDialog(env.photoViewer);
  env.dialogs.dispose();

  assert.equal(env.historyCalls.filter(c => c.type === 'go').length, 0);
  env.simulateUserBack();
  // dispose 이후에는 popstate가 닫기 버튼을 건드리지 않는다
  assert.equal(env.photoViewer.hidden, false);
});

test('pushState가 예외를 던지는 제한 환경에서도 모달 열기와 닫기가 정상 동작한다', () => {
  const env = createFakeEnvironment({ throwOnPush: true });
  env.dialogs.showDialog(env.photoViewer);
  assert.equal(env.photoViewer.hidden, false);
  assert.equal(env.history.scrollRestoration, 'auto');

  env.dialogs.closeDialog(env.photoViewer);
  assert.equal(env.photoViewer.hidden, true);
  assert.equal(env.historyCalls.filter(c => c.type === 'go').length, 0);
});

test('모달 히스토리 동기화 중 scrollRestoration을 manual로 유지해 닫힘 후 자동 스크롤이 덮어쓰이지 않는다', async () => {
  const env = createFakeEnvironment();
  assert.equal(env.history.scrollRestoration, 'auto');

  env.dialogs.showDialog(env.timetableDetail);
  assert.equal(env.historyCalls.at(-1).scrollRestorationBefore, 'manual', 'pushState 전에 기본 엔트리를 manual로 전환한다');
  assert.equal(env.history.scrollRestoration, 'manual');

  env.dialogs.showDialog(env.photoViewer);
  env.dialogs.closeDialog(env.photoViewer);
  env.flushPopStates();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(env.history.scrollRestoration, 'manual', '중첩 모달이 남아 있으면 manual을 유지한다');

  env.dialogs.closeDialog(env.timetableDetail);
  env.flushPopStates();
  assert.equal(env.history.scrollRestoration, 'manual', 'popstate 직후 브라우저 스크롤 복원 단계 동안 manual을 유지한다');

  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(env.history.scrollRestoration, 'auto', '정착 후 원래 scrollRestoration 값으로 복원한다');
});

test('dispose 시에는 hold 중이던 scrollRestoration을 즉시 복원한다', () => {
  const env = createFakeEnvironment();
  env.dialogs.showDialog(env.photoViewer);
  assert.equal(env.history.scrollRestoration, 'manual');
  env.dialogs.dispose();
  assert.equal(env.history.scrollRestoration, 'auto');
});
