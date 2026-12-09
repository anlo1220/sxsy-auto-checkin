'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'sxsy-auto-checkin.user.js'), 'utf8');
let scenarioCount = 0;

function element(text = '') {
  return {
    textContent: text,
    innerText: text,
    innerHTML: text,
    parentElement: null,
    getAttribute() { return null; }
  };
}

async function runScenario(url, {
  bodyText = '',
  statusText = '',
  buttonResult = null,
  remoteState = 'unsigned',
  returnPage = '',
  referrer = '',
  returnEnabled = true,
  successDelay = 0,
  retryAt = [],
  throwOnce = false,
  storageBlocked = false,
  inFrame = false,
  duplicate = false,
  topLabel = '',
  storage = new Map(),
  inspect = () => {}
} = {}) {
  scenarioCount += 1;
  const parsed = new URL(url);
  const navigations = [];
  const navigationTimes = [];
  const logs = [];
  const notifications = [];
  const alerts = [];
  const timers = new Map();
  const pending = new Set();
  const errors = [];
  let now = 0;
  let nextTimer = 0;
  let clicks = 0;
  let fetchCalls = 0;
  let retry;
  const body = element(bodyText);
  const button = buttonResult ? element() : null;
  const status = element(statusText);

  const schedule = (callback, delay, repeat = false) => {
    const id = ++nextTimer;
    timers.set(id, { callback, at: now + delay, delay, repeat });
    return id;
  };
  const observe = (result) => {
    if (!result || typeof result.then !== 'function') return;
    pending.add(result);
    result.then(() => pending.delete(result), (error) => {
      pending.delete(result);
      errors.push(error);
    });
  };
  class ClockDate extends Date {
    static now() { return now; }
  }
  const window = {
    navigator: {locks: {request: (_name, ...args) => args.at(-1)({})}},
    alert(message) { alerts.push(message); },
    confirm() { return true; },
    prompt() { return null; },
    setTimeout: schedule,
    clearTimeout(id) { timers.delete(id); }
  };
  window.self = window;
  window.top = inFrame ? {} : window;
  if (button) {
    button.click = () => {
      clicks += 1;
      if (throwOnce && clicks === 1) throw new Error('click failed');
      const finish = () => {
        if (buttonResult === 'success') Object.assign(status, element('签到成功'));
        if (buttonResult === 'alert-success') window.alert('签到成功');
        if (buttonResult === 'short-success') Object.assign(button, element('今日已签'));
      };
      if (successDelay) schedule(finish, successDelay);
      else finish();
    };
  }
  const document = {
    readyState: 'complete',
    body,
    referrer,
    addEventListener() {},
    querySelector(selector) {
      if (selector.startsWith('#um a[title=')) return element('Account A');
      if (selector === '#JD_sign[href*="operation=qiandao"][href*="format=text"]') return button;
      if (selector === 'a[href*="operation=qiandao"], #fx_checkin_b[src*="mini.gif"]') return button;
      return null;
    },
    querySelectorAll(selector) {
      if (selector.includes('#k_misign_topb')) return [status, button, element(topLabel)].filter(Boolean);
      return selector === 'p, div, span, li, td, th, strong' ? [element(bodyText)] : [];
    }
  };
  const location = {
    href: parsed.href,
    pathname: parsed.pathname,
    search: parsed.search,
    origin: parsed.origin,
    assign(target) { navigations.push(target); navigationTimes.push(now); },
    replace(target) { navigations.push(target); navigationTimes.push(now); }
  };
  if (returnPage) storage.set('sxsy:auto-checkin:return-page', returnPage);
  const sessionStorage = {
    getItem(key) {
      if (storageBlocked) throw new Error('storage blocked');
      return storage.get(key) ?? null;
    },
    removeItem(key) {
      if (storageBlocked) throw new Error('storage blocked');
      storage.delete(key);
    },
    setItem(key, value) {
      if (storageBlocked) throw new Error('storage blocked');
      storage.set(key, String(value));
    }
  };
  const stateText = {
    signed: '已签到',
    ranked: '您的签到排名：31641',
    unsigned: '您今天还没有签到',
    login: '',
    unknown: '',
    'unrelated-signed': '帖子：已签到',
    'quoted-ranking': '文章：您的签到排名：31641'
  };
  class DOMParser {
    parseFromString(remoteState) {
      const remoteText = stateText[remoteState] || '';
      return {
        body: element(remoteText),
        querySelector(selector) {
          if (selector.startsWith('#um a[title=')) return element('Account A');
          if (selector === 'input[name="username"], input[name="password"]') {
            return remoteState === 'login' ? element() : null;
          }
          if (selector === '#JD_sign[href*="operation=qiandao"][href*="format=text"]') {
            return ['unsigned', 'unrelated-signed'].includes(remoteState) ? element() : null;
          }
          return null;
        },
        querySelectorAll(selector) {
          if (selector.includes('#k_misign_topb')) return remoteState === 'signed' ? [element(remoteText)] : [];
          return selector === 'p, div, span, li, td, th, strong' ? [element(remoteText)] : [];
        }
      };
    }
  }
  async function fetch() {
    // Existing response fixtures model the homepage probe or the post-click recheck.
    if (button && !clicks && parsed.pathname.startsWith('/plugin.php')) {
      return {ok: true, url, text: async () => 'unsigned'};
    }
    fetchCalls += 1;
    if (remoteState === 'network-error') throw new Error('offline');
    if (remoteState === 'pending') return new Promise(() => {});
    return {
      ok: remoteState !== 'http-error',
      url: remoteState === 'login'
        ? 'https://sxsy18.com/member.php?mod=logging'
        : 'https://sxsy18.com/plugin.php?id=k_misign:sign',
      async text() {
        if (remoteState === 'text-pending') return new Promise(() => {});
        return remoteState;
      }
    };
  }

  vm.runInNewContext(duplicate ? source + '\n' + source : source, {
    Array,
    Boolean,
    Date: ClockDate,
    DOMParser,
    Number,
    Promise,
    Set,
    String,
    URL,
    URLSearchParams,
    clearInterval(id) { timers.delete(id); },
    console: { info(...args) { logs.push(args.join(' ')); } },
    document,
    fetch,
    location,
    sessionStorage,
    setInterval(callback, delay) { return schedule(callback, delay, true); },
    unsafeWindow: window,
    window,
    GM_getValue() { return returnEnabled; },
    GM_notification(value) { notifications.push(value.text); },
    GM_registerMenuCommand(label, callback) {
      if (label.includes('retry check-in now')) retry = callback;
    },
    GM_setValue() {}
  }, { filename: 'sxsy-auto-checkin.user.js' });

  const storageAtStart = new Map(storage);
  for (const at of retryAt) schedule(() => retry(), at);
  // Advance real interval semantics and drain async work before accepting a result.
  for (let count = 0; count < 250; count += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    if (errors.length) throw errors[0];
    if (!timers.size) break;
    const [id, timer] = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
    now = timer.at;
    if (timer.repeat) timer.at += timer.delay;
    else timers.delete(id);
    observe(timer.callback());
  }
  assert.equal(timers.size, 0, 'scenario must not leave pending timers');
  assert.equal(pending.size, 0, 'scenario must wait for async runs to finish');
  inspect({ logs, clicks, now, navigationTimes, storage, storageAtStart, fetchCalls, notifications, alerts });
  return navigations;
}

async function main() {
  const signPage = 'https://sxsy18.com/plugin.php?id=k_misign:sign';
  {
    const failures = [];
    const cases = [
      ['short signed label returns', () => runScenario(signPage, {
        bodyText: '您今天还没有签到', buttonResult: 'short-success',
        returnPage: 'https://sxsy18.com/index.php',
        inspect(result) {
          assert.deepEqual(result.navigationTimes, [500]);
          assert.equal(result.notifications.length, 1);
        }
      })],
      ['one nonblocking success message', () => runScenario(signPage, {
        buttonResult: 'alert-success',
        inspect(result) {
          assert.equal(result.alerts.length, 0, 'success alert must not block return');
          assert.equal(result.notifications.length, 1);
          assert.deepEqual(result.navigationTimes, [500]);
        }
      })],
      ['duplicate execution submits once', () => runScenario(signPage, {
        buttonResult: 'success', successDelay: 1000, duplicate: true,
        inspect(result) { assert.equal(result.clicks, 1); }
      })],
      ['fresh homepage signed control avoids another request', () => runScenario('https://sxsy18.com/index.php', {
        topLabel: '今日已签',
        inspect(result) { assert.equal(result.fetchCalls, 0); }
      })]
    ];
    for (const [name, test] of cases) {
      try { await test(); console.log('PASS:', name); }
      catch (error) { failures.push(name); console.error('FAIL:', name, error.message); }
    }
    assert.deepEqual(failures, []);
    if (process.argv.includes('--reported-bugs')) return;
  }
  assert.deepEqual(await runScenario('https://sxsy18.com/'), [signPage]);
  assert.deepEqual(await runScenario('https://sxsy18.com/forum.php'), [signPage]);
  assert.deepEqual(await runScenario('https://sxsy18.com/search.php?mod=forum'), []);
  assert.deepEqual(await runScenario('https://sxsy18.com/forum.php?mod=viewthread&tid=1'), []);
  assert.deepEqual(await runScenario('https://sxsy18.com/forum.php?mod=forumdisplay&fid=2'), []);
  assert.deepEqual(await runScenario('https://sxsy18.com/', { bodyText: '帖子内容：我已签到' }), [signPage]);
  assert.deepEqual(await runScenario('https://sxsy18.com/', { remoteState: 'unrelated-signed' }), [signPage]);
  assert.deepEqual(await runScenario('https://sxsy18.com/', { remoteState: 'quoted-ranking' }), []);
  assert.deepEqual(await runScenario(signPage, {
    bodyText: '帖子：已签到；别人的签到成功', buttonResult: 'success',
    inspect(result) { assert.equal(result.clicks, 1); }
  }), ['https://sxsy18.com/']);
  assert.deepEqual(await runScenario('https://sxsy18.com/', { remoteState: 'signed' }), []);
  assert.deepEqual(await runScenario('https://sxsy18.com/', { remoteState: 'unknown' }), []);
  assert.deepEqual(await runScenario('https://sxsy18.com/', { remoteState: 'login' }), []);
  for (const remoteState of ['pending', 'text-pending']) {
    assert.deepEqual(await runScenario('https://sxsy18.com/', {
      remoteState,
      retryAt: [13000],
      inspect(result) {
        assert.equal(result.fetchCalls, 2);
        assert.equal(result.now, 25000);
        assert.deepEqual(result.navigationTimes, []);
        assert.equal(result.logs.filter(line => line.includes('Background sign-in inspection timed out')).length, 2);
      }
    }), []);
  }
  assert.deepEqual(await runScenario(`${signPage}&operation=qiandao&format=text`, { bodyText: '签到成功' }), ['https://sxsy18.com/']);
  assert.deepEqual(await runScenario(`${signPage}&operation=qiandao&format=text`, { bodyText: '验证码错误' }), []);
  assert.deepEqual(await runScenario(signPage, { bodyText: '您今天还没有签到', buttonResult: 'success' }), ['https://sxsy18.com/']);
  assert.deepEqual(await runScenario(signPage, {
    bodyText: '您今天还没有签到', buttonResult: 'failure',
    inspect(result) {
      assert.equal(result.now, 12000);
      assert(result.logs.some(line => line.includes('Check-in was clicked, but the page did not confirm success')));
      assert.equal(result.storage.size, 0);
    }
  }), []);
  const previousPage = 'https://sxsy18.com/search.php?mod=forum';
  assert.deepEqual(await runScenario(signPage, { statusText: '已签到', returnPage: previousPage }), [previousPage]);
  assert.deepEqual(await runScenario(signPage, { bodyText: '您的签到排名：31641', returnPage: previousPage }), [previousPage]);
  assert.deepEqual(await runScenario(signPage, {
    bodyText: '您今天还没有签到',
    buttonResult: 'alert-success',
    returnPage: previousPage
  }), [previousPage]);
  const slashSignPage = 'https://sxsy18.com/plugin.php/?id=k_misign:sign';
  assert.deepEqual(await runScenario(slashSignPage, {
    bodyText: '您今天还没有签到',
    buttonResult: 'success',
    returnPage: previousPage
  }), [previousPage]);
  assert.deepEqual(await runScenario(`${signPage}&operation=qiandao&format=text`, {
    bodyText: '签到成功',
    returnPage: slashSignPage
  }), ['https://sxsy18.com/']);
  assert.deepEqual(await runScenario(signPage, {bodyText: '您的签到排名：31641', referrer: previousPage}), []);
  assert.deepEqual(await runScenario(signPage, {statusText: '已签到', returnPage: slashSignPage}), []);
  assert.deepEqual(await runScenario(signPage, {statusText: '已签到', returnPage: 'https://example.com/'}), []);
  assert.deepEqual(await runScenario(signPage, {
    statusText: '已签到', returnPage: previousPage, returnEnabled: false,
    inspect(result) { assert.equal(result.storage.size, 0); }
  }), []);
  assert.deepEqual(await runScenario(signPage, {
    bodyText: '您今天还没有签到', buttonResult: 'success', successDelay: 1000,
    returnPage: previousPage, retryAt: [800, 1300, 2400],
    inspect(result) {
      assert.equal(result.clicks, 1);
      assert.deepEqual(result.navigationTimes, [1500]);
      assert.equal(result.storage.get('sxsy:auto-checkin:return-page'), previousPage);
    }
  }), [previousPage]);
  assert.deepEqual(await runScenario(signPage, {
    bodyText: '您今天还没有签到', buttonResult: 'failure', retryAt: [13400],
    inspect(result) {
      assert.equal(result.clicks, 2);
      assert.equal(result.logs.filter(line => line.includes('Check-in was clicked, but the page did not confirm success')).length, 2);
    }
  }), []);
  assert.deepEqual(await runScenario(signPage, {
    bodyText: '您今天还没有签到', buttonResult: 'success', throwOnce: true, retryAt: [1500],
    inspect(result) {
      assert.equal(result.clicks, 2);
      assert(result.logs.some(line => line.includes('Check-in stopped because of an error')));
    }
  }), ['https://sxsy18.com/']);
  assert.deepEqual(await runScenario(signPage, {
    inspect(result) {
      assert.equal(result.now, 12000);
      assert(result.logs.some(line => line.includes('No check-in link found')));
    }
  }), []);
  assert.deepEqual(await runScenario(signPage, {
    bodyText: '您今天还没有签到', buttonResult: 'success', storageBlocked: true, referrer: previousPage
  }), [previousPage]);
  assert.deepEqual(await runScenario(signPage, {statusText: '已签到', storageBlocked: true}), []);
  assert.deepEqual(await runScenario(signPage, {
    buttonResult: 'failure', remoteState: 'ranked', returnPage: previousPage,
    inspect(result) {
      assert.equal(result.clicks, 1);
      assert.equal(result.fetchCalls, 1);
      assert.deepEqual(result.navigationTimes, [12500]);
      assert.deepEqual(result.notifications, ['尚香书苑：簽到成功']);
      assert.equal(result.storage.get('sxsy:auto-checkin:return-page'), previousPage);
    }
  }), [previousPage]);
  assert.deepEqual(await runScenario(signPage, {
    buttonResult: 'failure', remoteState: 'ranked', returnEnabled: false,
    inspect(result) {
      assert.equal(result.clicks, 1);
      assert.equal(result.fetchCalls, 1);
      assert.equal(result.notifications.length, 1);
      assert.equal(result.storage.size, 0);
    }
  }), []);
  assert.deepEqual(await runScenario(signPage, {
    buttonResult: 'alert-success', successDelay: 100, returnPage: previousPage,
    inspect(result) {
      assert.deepEqual(result.navigationTimes, [600], 'native success alert must wake the wait without polling delay');
      assert.equal(result.fetchCalls, 0);
    }
  }), [previousPage]);
  assert.deepEqual(await runScenario(signPage, {
    buttonResult: 'success', successDelay: 13000, remoteState: 'pending', returnPage: previousPage,
    inspect(result) {
      assert.equal(result.clicks, 1);
      assert.equal(result.fetchCalls, 1);
      assert.deepEqual(result.navigationTimes, [16500]);
      assert.deepEqual(result.notifications, ['尚香书苑：簽到成功']);
    }
  }), [previousPage]);
  for (const remoteState of ['unknown', 'login', 'http-error', 'network-error']) {
    assert.deepEqual(await runScenario(signPage, {
      buttonResult: 'failure', remoteState, returnPage: previousPage,
      inspect(result) {
        assert.equal(result.clicks, 1);
        assert.equal(result.fetchCalls, 1);
        assert.equal(result.notifications.length, 1);
        assert.equal(result.storage.size, 0);
      }
    }), []);
  }
  for (const remoteState of ['pending', 'text-pending']) {
    assert.deepEqual(await runScenario(signPage, {
      buttonResult: 'failure', remoteState, returnPage: previousPage, retryAt: [13000],
      inspect(result) {
        assert.equal(result.clicks, 1, 'unconfirmed submission must not be resent automatically');
        assert.equal(result.fetchCalls, 1);
        assert.equal(result.now, 16000, 'recheck is limited to four seconds');
        assert.equal(result.notifications.length, 1);
        assert.equal(result.storage.size, 0);
      }
    }), []);
  }
  for (const remoteState of ['ranked', 'http-error', 'network-error']) {
    assert.deepEqual(await runScenario('https://sxsy18.com/', {remoteState}), []);
  }
  const sharedStorage = new Map();
  assert.deepEqual(await runScenario('https://sxsy18.com/index.php', {storage: sharedStorage}), [signPage]);
  assert.deepEqual(await runScenario(signPage, {
    storage: sharedStorage, bodyText: '您的签到排名：31641'
  }), ['https://sxsy18.com/index.php']);
  assert.equal(sharedStorage.get('sxsy:auto-checkin:return-page'), 'https://sxsy18.com/index.php');
  // The first navigation can be cancelled by the site's delayed reload.
  assert.deepEqual(await runScenario(signPage, {
    storage: sharedStorage, bodyText: '您的签到排名：31641'
  }), ['https://sxsy18.com/index.php']);
  assert.deepEqual(await runScenario('https://sxsy18.com/index.php', {
    storage: sharedStorage, remoteState: 'signed',
    inspect(result) {
      assert.equal(result.storageAtStart.size, 0);
      assert(result.logs.some(line => line.includes('Return page loaded.')));
    }
  }), []);
  assert.equal(sharedStorage.size, 0);
  assert.deepEqual(await runScenario(signPage, {
    storage: sharedStorage, bodyText: '您的签到排名：31641'
  }), []);
  assert.deepEqual(await runScenario('https://sxsy18.com/index.php', {
    storage: sharedStorage, remoteState: 'unsigned'
  }), [signPage]);

  const fallbackStorage = new Map();
  assert.deepEqual(await runScenario(`${signPage}&operation=qiandao&format=text`, {
    bodyText: '签到成功', storage: fallbackStorage
  }), ['https://sxsy18.com/']);
  assert.deepEqual(await runScenario(signPage, {
    statusText: '已签到', storage: fallbackStorage
  }), ['https://sxsy18.com/']);
  assert.deepEqual(await runScenario(previousPage, {
    returnPage: previousPage,
    inspect(result) { assert.equal(result.storageAtStart.size, 0); }
  }), []);
  assert.deepEqual(await runScenario('https://sxsy18.com/', {
    inFrame: true, returnPage: previousPage,
    inspect(result) {
      assert.equal(result.storage.get('sxsy:auto-checkin:return-page'), previousPage);
      assert.equal(result.fetchCalls, 0);
    }
  }), []);
  assert.deepEqual(await runScenario(signPage, {
    inFrame: true, buttonResult: 'success',
    inspect(result) { assert.equal(result.clicks, 0); }
  }), []);
  console.log(`${scenarioCount} userscript regression scenarios passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
