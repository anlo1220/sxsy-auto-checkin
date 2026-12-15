'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const source = fs.readFileSync(path.join(__dirname, 'sxsy-auto-checkin.user.js'), 'utf8');
const origin = 'https://sxsy-review.invalid';
const signPath = '/plugin.php?id=k_misign:sign';
const accountLink = '<a title="访问我的空间" href="/home.php?mod=space&amp;uid=123">Account A</a>';
const accountHeader = '<div id="um">' + accountLink + '</div>';
const initialization = `
  globalThis.GM_getValue = (_key, fallback) => fallback;
  globalThis.GM_setValue = () => {};
  globalThis.GM_notification = ({ text }) => console.info('NOTIFICATION: ' + text);
  globalThis.GM_registerMenuCommand = (label, callback) => {
    if (label.includes('retry check-in now')) globalThis.retryCheckin = callback;
  };
` + source;

async function testReportedFlow(browser, mode, returnEnabled = true) {
  const context = await browser.newContext();
  try {
    let signed = false;
    let submissions = 0;
    let inspections = 0;
    const messages = [];
    const dialogs = [];
    const errors = [];
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      assert.equal(url.origin, origin);
      if (url.pathname === '/checkin') {
        submissions += 1;
        signed = true;
        await route.fulfill({contentType: 'text/plain', body: 'ok'});
        return;
      }
      let html = `<a id="k_misign_topb">${signed ? '今日已签' : '点击签到'}</a><p>帖子：已签到</p>`;
      if (url.pathname === '/plugin.php') {
        if (!request.isNavigationRequest()) inspections += 1;
        html = signed ? '<a id="JD_sign">今日已签</a>' : `
          <a id="k_misign_topb" style="display:none">今日已签</a>
          <a id="JD_sign" href="${signPath}&operation=qiandao&format=text">签到</a>
          <script>
            let readyAt = performance.now();
            document.addEventListener('DOMContentLoaded', () => { readyAt = performance.now(); });
            document.querySelector('#JD_sign').addEventListener('click', async event => {
              event.preventDefault();
              console.info('CLICK_DELAY: ' + (performance.now() - readyAt));
              await fetch('/checkin');
              globalThis.confirmedAt = performance.now();
              if (${JSON.stringify(mode)} === 'alert') alert('签到成功');
              else {
                const button = document.querySelector('#JD_sign');
                button.removeAttribute('href');
                button.textContent = ${JSON.stringify(mode)};
              }
              setTimeout(() => console.info('RETURN_ELAPSED: ' + (performance.now() - confirmedAt)), 480);
            });
          </script>`;
      }
      await route.fulfill({contentType: 'text/html; charset=utf-8', body: '<!doctype html><body>' + accountHeader + html});
    });
    // Reproduce two installed instances in the same document.
    await context.addInitScript({content: initialization.replace(
      '(_key, fallback) => fallback', `(_key, fallback) => ${returnEnabled}`
    ) + '\n' + source});
    const page = await context.newPage();
    page.on('console', message => messages.push(message.text()));
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); });
    const done = page.waitForEvent('console', {
      predicate: message => message.text().includes(returnEnabled
        ? "current account's check-in control shows already checked in today"
        : 'Return setting is off'), timeout: 10000
    });
    await page.goto(origin + '/index.php');
    await done;
    assert.equal(page.url(), origin + (returnEnabled ? '/index.php' : signPath));
    assert.equal(submissions, 1);
    assert.equal(inspections, 2, 'homepage inspection and locked submission check');
    assert.equal(messages.filter(message => message.startsWith('NOTIFICATION:')).length, 1);
    assert.deepEqual(dialogs, []);
    assert.deepEqual(errors, []);
    const clickDelay = Number(messages.find(message => message.startsWith('CLICK_DELAY:')).split(': ')[1]);
    assert(clickDelay < 250, `ready button should be clicked without fixed waits: ${clickDelay}`);
    if (returnEnabled) assert(messages.some(message => message.startsWith('RETURN_ELAPSED:')));
    assert.equal(await page.evaluate(() => sessionStorage.getItem('sxsy:auto-checkin:return-page')), null);
    console.log(`PASS: ${mode}, return=${returnEnabled}; one notification/submission, immediate click, hidden control ignored`);
  } finally {
    await context.close();
  }
}

async function testUnrelatedDialogs(browser) {
  const context = await browser.newContext();
  try {
    await context.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: `
      <!doctype html><body><p id="result"></p><script>
        document.querySelector('#result').textContent = prompt('金額：8 - 3 = ?');
        alert('已签到：文章內容');
      </script>`}));
    await context.addInitScript({content: initialization});
    const page = await context.newPage();
    const dialogs = [];
    page.on('dialog', async dialog => {
      dialogs.push(dialog.message());
      if (dialog.type() === 'prompt') await dialog.accept('manual');
      else await dialog.dismiss();
    });
    await page.goto(origin + '/search.php');
    assert.equal(await page.locator('#result').innerText(), 'manual');
    assert.equal(dialogs.length, 2);
    console.log('PASS: unrelated arithmetic prompt and alert are preserved');
  } finally {
    await context.close();
  }
}

async function testInterruptedReturn(browser) {
  const context = await browser.newContext();
  try {
    let signed = false;
    let submissions = 0;
    let returnRequests = 0;
    let cancelledReturns = 0;
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, origin);
      if (url.pathname === '/checkin') {
        submissions += 1;
        await new Promise(resolve => setTimeout(resolve, 900));
        signed = true;
        await route.fulfill({contentType: 'text/plain', body: 'ok'});
        return;
      }
      if (signed && url.pathname === '/index.php') {
        returnRequests += 1;
        // Keep the return request in flight past the site's 900 ms reload.
        await new Promise(resolve => setTimeout(resolve, 1600));
      }
      let html = '<p>Home</p>';
      if (url.pathname === '/plugin.php') {
        html = signed ? '<p>您的签到排名：47290</p>' : `
          <p>您今天还没有签到</p>
          <a id="JD_sign" href="${signPath}&operation=qiandao&format=text">签到</a>
          <div id="k_misign_sign_tip"></div>
          <script>
            document.querySelector('#JD_sign').addEventListener('click', async event => {
              event.preventDefault();
              await fetch('/checkin');
              document.querySelector('#k_misign_sign_tip').textContent = '签到成功';
              setTimeout(function(){window.location.reload();}, 900);
            });
          </script>`;
      }
      await route.fulfill({contentType: 'text/html; charset=utf-8', body: '<!doctype html><body>' + accountHeader + html});
    });
    await context.addInitScript({content: initialization});
    const page = await context.newPage();
    page.on('requestfailed', request => {
      if (request.isNavigationRequest() && request.url() === origin + '/index.php') cancelledReturns += 1;
    });
    const finished = page.waitForEvent('console', {
      predicate: message => /background check shows already checked in today|Stay on the manually opened sign-in page/.test(message.text()),
      timeout: 15000
    });
    await page.goto(origin + '/index.php');
    await finished;
    assert.equal(page.url(), origin + '/index.php', 'site reload must not lose the interrupted return destination');
    assert.equal(submissions, 1);
    assert.equal(returnRequests, 2, 'reload must interrupt the first return and resume it once');
    assert.equal(cancelledReturns, 1);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('sxsy:auto-checkin:return-page')), null);

    const stayed = page.waitForEvent('console', {
      predicate: message => message.text().includes('Stay on the manually opened sign-in page'), timeout: 5000
    });
    await page.goto(origin + signPath);
    await stayed;
    assert.equal(page.url(), origin + signPath);
    assert.equal(submissions, 1);
    console.log('PASS: site 900 ms reload cancels slow return; source survives; one submission; same-tab manual ranking stays');
  } finally {
    await context.close();
  }
}

async function testRestrictedStatusAndObserver(browser) {
  const context = await browser.newContext();
  try {
    let signed = false;
    let submissions = 0;
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, origin);
      if (url.pathname === '/checkin') {
        submissions++;
        signed = true;
        await route.fulfill({contentType: 'text/plain', body: 'ok'});
        return;
      }
      const html = url.pathname !== '/plugin.php' ? `<a id="k_misign_topb">${signed ? '今日已签' : '签到'}</a>` : `
        <a id="k_misign_topb" style="display:none !important">今日已签</a>
        <section id="checkin"><a id="JD_sign" href="${signPath}&operation=qiandao&format=text">签到</a>
          <div id="k_misign_sign_tip"></div></section>
        <article id="posts"><p>帖子：已签到；别人的签到成功</p><span title="已签到">文章</span></article>
        <script>
          Object.defineProperty(document.body, 'innerText', {get() {throw new Error('whole-body status scan');}});
          document.querySelector('#JD_sign').addEventListener('click', async event => {
            event.preventDefault();
            await fetch('/checkin');
            let count = 0;
            const timer = setInterval(() => {
              document.querySelector('#posts').append(document.createElement('p'));
              if (++count === 20) clearInterval(timer);
            }, 10);
            setTimeout(() => {document.querySelector('#k_misign_sign_tip').textContent = '签到成功';}, 250);
            setTimeout(() => console.info('MONITOR: ' + JSON.stringify({targets: observedTargets, deliveries: observerDeliveries})), 350);
          });
        </script>`;
      await route.fulfill({contentType: 'text/html; charset=utf-8', body: '<!doctype html><body>' + accountHeader + html});
    });
    await context.addInitScript({content: `
      globalThis.observedTargets = [];
      globalThis.observerDeliveries = 0;
      const NativeObserver = MutationObserver;
      globalThis.MutationObserver = class extends NativeObserver {
        constructor(callback) {super((...args) => {observerDeliveries++; callback(...args);});}
        observe(target, options) {observedTargets.push(target.id || target.tagName); return super.observe(target, options);}
      };
    ` + initialization});
    const page = await context.newPage();
    const errors = [];
    const messages = [];
    page.on('console', message => messages.push(message.text()));
    page.on('pageerror', error => errors.push(error.message));
    const finished = page.waitForEvent('console', {
      predicate: message => message.text().includes('requesting return'), timeout: 5000
    });
    await page.goto(origin + '/index.php');
    await finished;
    const monitoring = JSON.parse(messages.find(message => message.startsWith('MONITOR:')).slice(9));
    assert(monitoring.targets.length > 0);
    assert(!monitoring.targets.includes('BODY'), 'ready controls must not observe the whole page');
    assert(monitoring.deliveries <= 3, 'unrelated article mutations must not repeatedly inspect status');
    await page.waitForURL(origin + '/index.php');
    assert.equal(submissions, 1);
    assert.deepEqual(errors, []);
    console.log('PASS: visible unrelated signed text ignored; hidden !important ignored; no body text scan or article observer');
  } finally {
    await context.close();
  }
}

async function testTimeoutRecheck(browser, pending = false) {
  const context = await browser.newContext();
  try {
    let signed = false;
    let submissions = 0;
    let inspections = 0;
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      assert.equal(url.origin, origin);
      if (url.pathname === '/checkin') {
        submissions++;
        signed = true;
        await route.fulfill({contentType: 'text/plain', body: 'ok'});
        return;
      }
      let html = `<a id="k_misign_topb">${signed ? '今日已签' : '签到'}</a>`;
      if (url.pathname === '/plugin.php') {
        if (!request.isNavigationRequest()) inspections++;
        html = signed ? '<div><span>您的签到排名：</span><strong>31641</strong></div>' : `
          <a id="JD_sign" href="${signPath}&operation=qiandao&format=text">签到</a>
          <script>
            document.querySelector('#JD_sign').addEventListener('click', async event => {
              event.preventDefault();
              await fetch('/checkin');
              console.info('SUBMITTED_WITHOUT_UI');
            });
          </script>`;
      }
      await route.fulfill({contentType: 'text/html; charset=utf-8', body: '<!doctype html><body>' + accountHeader + html});
    });
    await context.addInitScript({content: `
      const nativeFetch = fetch;
      let preflightDone = false;
      globalThis.fetch = (input, options) => {
        if (location.pathname === '/plugin.php' && String(input).includes('id=k_misign:sign')) {
          if (!preflightDone) { preflightDone = true; return nativeFetch(input, options); }
          console.info('RECHECK_REQUEST');
          if (${pending}) return new Promise(() => {});
        }
        return nativeFetch(input, options);
      };
    ` + initialization});
    const page = await context.newPage();
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    const messages = [];
    page.on('console', message => messages.push(message.text()));
    const submitted = page.waitForEvent('console', {
      predicate: message => message.text() === 'SUBMITTED_WITHOUT_UI', timeout: 5000
    });
    await page.goto(origin + '/index.php');
    await submitted;
    const notified = page.waitForEvent('console', {
      predicate: message => message.text().startsWith('NOTIFICATION:'), timeout: 5000
    });
    await page.clock.runFor(12000);
    if (pending) {
      assert.equal(await page.evaluate(() => sessionStorage.getItem('sxsy:auto-checkin:return-page')), origin + '/index.php');
      await page.clock.runFor(4000);
    }
    await notified;
    if (pending) {
      assert.equal(page.url(), origin + signPath);
    } else {
      const returned = page.waitForURL(origin + '/index.php');
      await page.clock.runFor(500);
      await returned;
    }
    assert.equal(submissions, 1);
    assert.equal(inspections, pending ? 2 : 3);
    assert.equal(messages.filter(message => message === 'RECHECK_REQUEST').length, 1);
    assert.equal(messages.filter(message => message.startsWith('NOTIFICATION:')).length, 1);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('sxsy:auto-checkin:return-page')), null);
    console.log(`PASS: timed-out UI, recheck=${pending ? 'stalled and bounded' : 'signed and returned'}; one submission/notification, source retained during recheck`);
  } finally {
    await context.close();
  }
}

async function testPersonalRankingLayouts(browser) {
  const context = await browser.newContext();
  try {
    const layouts = [
      '您的签到排名：31641',
      '<div>您的签到排名：31641<p>其他帳號：已签到</p></div>',
      '<div><span>您的签到排名：</span><strong>31641</strong></div>'
    ];
    await context.route('**/*', route => {
      const index = Number(new URL(route.request().url()).searchParams.get('layout'));
      return route.fulfill({contentType: 'text/html; charset=utf-8', body: '<!doctype html><body>' + layouts[index]});
    });
    await context.addInitScript({content: initialization});
    const page = await context.newPage();
    for (let index = 0; index < layouts.length; index++) {
      const stayed = page.waitForEvent('console', {
        predicate: message => message.text().includes('Stay on the manually opened sign-in page'), timeout: 5000
      });
      await page.goto(origin + signPath + '&layout=' + index);
      await stayed;
      assert.equal(page.url(), origin + signPath + '&layout=' + index);
    }
    console.log('PASS: personal ranking in raw body, direct text, or nested labels is recognized without navigation');
  } finally {
    await context.close();
  }
}

async function testNewPlugin(browser) {
  const context = await browser.newContext();
  try {
    const plugin = '/plugin.php?id=sx_signin:index';
    let signed = false;
    let submissions = 0;
    let inspections = 0;
    let visits = 0;
    let notifications = 0;
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, origin);
      let body = '<div id="um">' + accountLink + '<a href="' + plugin + '">已签 6 天</a></div>';
      if (url.pathname === '/submit') {
        signed = true;
        submissions++;
      } else if (url.pathname === '/plugin.php') {
        assert.equal(url.search, '?id=sx_signin:index');
        if (route.request().isNavigationRequest()) visits++;
        else inspections++;
        body = accountHeader + '<p>今日已签到 51049 人</p>' + (signed
          ? '<button id="signin-btn" disabled>已签到</button>'
          : '<button id="signin-btn" onclick="fetch(\'/submit\').then(() => {this.disabled=true;this.textContent=\'已签到\'})">立即签到</button>');
      }
      await route.fulfill({contentType:'text/html; charset=utf-8', body});
    });
    await context.addInitScript({content: initialization});
    const page = await context.newPage();
    page.on('console', message => { if (message.text().startsWith('NOTIFICATION:')) notifications++; });
    const skip = page.waitForEvent('console', {predicate: m => m.text().includes('Non-start page')});
    await page.goto(origin + '/index.php?mod=search');
    await skip;
    assert.equal(inspections, 0);
    const done = page.waitForEvent('console', {predicate: m => m.text().includes('background check shows already checked in')});
    await page.goto(origin + '/index.php');
    await done;
    assert.equal(page.url(), origin + '/index.php');
    assert.deepEqual([submissions, notifications, visits, inspections], [1, 1, 1, 3]);
    console.log('PASS: sx_signin account link, unsigned click, one notification, return and signed recheck; search stays put');
  } finally {
    await context.close();
  }
}

async function testImageCaptcha(browser) {
  const context = await browser.newContext();
  const plugin = '/plugin.php?id=sx_signin:index';
  const home = origin + '/forum.php?mod=index';
  const submissions = [];
  const dialogs = [];
  const notifications = [];
  const errors = [];
  let signed = false;
  let changedAccount = false;
  let inspections = 0;
  let images = 0;
  let release;
  let gate;
  try {
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      assert.equal(url.origin, origin);
      if (url.pathname === '/image') {
        images++;
        return route.fulfill({contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
      }
      if (url.pathname === '/submit') {
        submissions.push(request.postData());
        signed = request.postData() === 'AB12';
        return route.fulfill({json:{code:signed ? 0 : 11}});
      }
      let body = '<div id="um">' + accountLink + '<a href="' + plugin + '">已签 6 天</a></div>';
      if (url.pathname === '/plugin.php') {
        if (!request.isNavigationRequest()) {
          inspections++;
          await gate;
          if (changedAccount) body = body.replace('uid=123', 'uid=456');
        }
        body += '<p>今日已签到 37997 人</p>' + (signed
          ? '<p id="signin-status-text">今日已签到</p>'
          : `<p id="signin-status-text">今日未签到</p>
             <button type="button" id="signin-btn">立即签到</button>
             <div id="signin-captcha">
               <input type="text" id="signin-seccode" maxlength="4" autocomplete="off">
               <img id="signin-seccode-img" src="/image?t=1">
               <button id="signin-seccode-refresh">换一张</button>
             </div>
             <script>
               const field = document.querySelector('#signin-seccode');
               const refresh = document.querySelector('#signin-seccode-refresh');
               refresh.onclick = () => {
                 document.querySelector('#signin-seccode-img').src = '/image?t=' + Date.now();
                 field.value = '';
                 field.focus();
               };
               document.querySelector('#signin-btn').onclick = async function () {
                 this.disabled = true;
                 const result = await fetch('/submit', {method:'POST', body:field.value}).then(r => r.json());
                 if (result.code === 11) {
                   this.disabled = false;
                   refresh.click();
                   alert('验证码错误');
                 } else {
                   this.textContent = '已签到';
                   document.querySelector('#signin-status-text').textContent = '今日已签到';
                   document.querySelector('#signin-captcha').style.display = 'none';
                 }
               };
             </script>`);
      }
      await route.fulfill({contentType:'text/html; charset=utf-8', body});
    });
    await context.addInitScript({content: initialization});
    const page = await context.newPage();
    page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); });
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => { if (msg.text().startsWith('NOTIFICATION:')) notifications.push(msg.text()); });
    const logged = text => page.waitForEvent('console', {predicate:m => m.text().includes(text), timeout:5000});
    const input = page.locator('#signin-seccode');
    await page.goto(home);
    await page.waitForSelector('#signin-seccode:focus');
    await page.waitForLoadState('load');
    assert.equal(page.url(), origin + plugin);
    assert.equal(await page.locator('small[role=status]').count(), 1);
    await page.evaluate(() => retryCheckin());
    await input.evaluate(field => {
      field.value = 'AB12';
      field.dispatchEvent(new Event('input', {bubbles:true}));
    });
    await input.fill('AB1');
    await page.evaluate(() => retryCheckin());
    assert.deepEqual([submissions.length, inspections, images], [0, 1, 1]);
    assert.equal(await page.evaluate(async () => (await navigator.locks.query()).held.length), 0);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('sxsy:auto-checkin:return-page')), home);

    changedAccount = true;
    const mismatch = logged('Account changed');
    await input.press('2');
    await mismatch;
    assert.deepEqual(submissions, []);
    changedAccount = false;
    gate = new Promise(resolve => { release = resolve; });
    const checking = page.waitForRequest(req => req.url() === origin + plugin);
    await input.fill('CDEF');
    await checking;
    await page.locator('#signin-seccode-refresh').click();
    const skipped = logged('Verification changed');
    release();
    await skipped;
    assert.deepEqual(submissions, []);

    const rejected = logged('Sign-in button re-enabled');
    await input.fill('ERR1');
    await rejected;
    await page.waitForSelector('#signin-seccode:focus');
    assert.equal(await input.inputValue(), '');
    assert.deepEqual(dialogs, ['验证码错误']);
    assert.deepEqual(submissions, ['ERR1']);
    assert.equal(page.url(), origin + plugin);
    const returned = logged('background check shows already checked in');
    await input.pressSequentially('AB12');
    await returned;
    assert.deepEqual(submissions, ['ERR1', 'AB12']);
    assert.equal(page.url(), home);
    assert.equal(images, 3, 'background checks must not load another challenge');
    assert.equal(notifications.length, 2, 'account warning and success only');
    assert.match(notifications[1], /簽到成功/);
    signed = false;
    await page.goto(origin + plugin);
    await page.waitForSelector('#signin-seccode:focus');
    signed = true; // Another tab signed while the user was entering the code.
    const elsewhere = logged('Already signed at submission check');
    await input.fill('AB12');
    await elsewhere;
    assert.deepEqual(submissions, ['ERR1', 'AB12']);
    assert.equal(notifications.length, 2);
    assert.deepEqual(errors, []);
    console.log('PASS: captcha waits without locks, checks account and refresh, handles wrong code, returns once after success');
  } finally {
    release?.();
    await context.close();
  }
}

async function testConcurrentAccounts(browser, uncertain = false) {
  const context = await browser.newContext();
  const signed = new Set();
  const submissions = [];
  let allowFirst;
  const holdFirst = new Promise(resolve => { allowFirst = resolve; });
  try {
    await context.addInitScript({content: initialization.replace('(_key, fallback) => fallback', '() => false')});
    await context.route('**/*', async route => {
      const account = (await route.request().headerValue('cookie'))?.match(/account=(\w+)/)?.[1];
      assert(account);
      const url = new URL(route.request().url());
      if (url.pathname === '/submit') {
        submissions.push(account);
        if (submissions.length === 1) await holdFirst;
        if (uncertain) return route.abort('failed');
        signed.add(account);
        await route.fulfill({body:'ok'});
        return;
      }
      const body = '<div id="um"><a title="访问我的空间">' + account + '</a></div>' +
        (signed.has(account) ? '<button id="signin-btn" disabled>已签到</button>' :
          `<button id="signin-btn" onclick="fetch('/submit').then(() => {this.disabled=true; this.textContent='已签到'})">立即签到</button>`);
      await route.fulfill({contentType:'text/html; charset=utf-8', body});
    });
    const switchTo = value => context.addCookies([{name:'account', value, url:origin}]);
    await switchTo('A');
    const [first, second] = await Promise.all([context.newPage(), context.newPage()]);
    let notifications = 0;
    for (const page of [first, second]) page.on('console', msg => {
      if (msg.text().startsWith('NOTIFICATION:')) notifications++;
    });
    const plugin = origin + '/plugin.php?id=sx_signin:index';
    const done = Promise.all([first, second].map(page => page.waitForEvent('console', {
      predicate: msg => /Already signed at submission check|Return setting is off|No submission: account busy|NOTIFICATION: SXSY check-in was not confirmed/.test(msg.text())
    })));
    await Promise.all([first.goto(plugin), second.goto(plugin)]);
    await first.waitForFunction(async () => (await navigator.locks.query()).pending.some(lock => lock.name === 'sxsy:auto-checkin:submit'));
    allowFirst();
    await done;
    assert.deepEqual(submissions, ['A']);
    assert.equal(notifications, 1);
    if (uncertain) {
      console.log('PASS: an uncertain first attempt does not trigger a queued duplicate submission');
      return;
    }
    await switchTo('B');
    const stale = [first, second][await first.locator('#signin-btn').isDisabled() ? 1 : 0];
    const mismatch = stale.waitForEvent('console', {predicate: msg => msg.text().includes('Account changed')});
    await stale.evaluate(() => retryCheckin());
    await mismatch;
    assert.deepEqual(submissions, ['A']);
    const confirmed = stale.waitForEvent('console', {predicate: msg => msg.text().startsWith('NOTIFICATION:')});
    await stale.reload();
    await confirmed;
    assert.deepEqual(submissions, ['A', 'B']);
    assert.equal(notifications, 3, 'two successes and one account mismatch warning');
    console.log('PASS: overlapping tabs submit A once, stale A tab skips after account switch, fresh B signs independently');
  } finally {
    allowFirst();
    await context.close();
  }
}

async function testIdentityRetryAndMenu(browser) {
  const context = await browser.newContext();
  try {
    let pageHeader = '';
    let remoteHeader = accountHeader;
    let signed = false;
    let submissions = 0;
    let inspections = 0;
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      assert.equal(url.origin, origin);
      if (url.pathname === '/submit') {
        submissions++;
        signed = true;
        return route.fulfill({body:'ok'});
      }
      if (!request.isNavigationRequest()) inspections++;
      const button = signed ? '<button id="signin-btn" disabled>已签到</button>' :
        `<button id="signin-btn" onclick="fetch('/submit').then(()=>{this.disabled=true;this.textContent='已签到'})">立即签到</button>`;
      return route.fulfill({contentType:'text/html; charset=utf-8', body:(request.isNavigationRequest() ? pageHeader : remoteHeader) + button});
    });
    await context.addInitScript({content: `
      globalThis.menus = new Map();
      globalThis.GM_registerMenuCommand = (name, cb) => menus.set(name, cb);
      globalThis.GM_notification = ({text}) => console.info('NOTIFICATION: ' + text);
      globalThis.GM_getValue = () => sessionStorage.getItem('pref') === 'true';
      globalThis.GM_setValue = (_, value) => sessionStorage.setItem('pref', value);
    ` + source});
    const page = await context.newPage();
    const plugin = origin + '/plugin.php?id=sx_signin:index';
    const retry = () => page.evaluate(() => menus.get('尚香书苑 SXSY: retry check-in now')());
    const waitForLog = text => page.waitForEvent('console', {predicate: msg => msg.text().includes(text), timeout:5000});
    for (const [local, remote] of [
      ['', accountHeader], [accountHeader, ''], ['', ''],
      [accountHeader, accountHeader.replace('uid=123', 'uid=456')]
    ]) {
      pageHeader = local;
      remoteHeader = remote;
      const blocked = waitForLog('無法確認目前帳號');
      await page.goto(plugin);
      await blocked;
      assert.equal(submissions, 0);
    }
    pageHeader = accountHeader;
    remoteHeader = accountHeader.replace('/home.php?mod=space&amp;uid=123', '/space-uid-123.html').replace('Account A', 'Renamed A');
    const success = waitForLog('Return setting is off');
    await page.goto(plugin);
    await success;
    assert.equal(submissions, 1);
    const before = inspections;
    await retry();
    assert.equal(inspections, before + 1);
    assert.equal(submissions, 1, 'already signed on server: no repeat click');
    signed = false;
    await page.locator('#signin-btn').evaluate(b => {b.disabled=false; b.textContent='立即签到';});
    await retry();
    assert.equal(submissions, 2, 'same tab can sign after the server and button reset');
    signed = false;
    const refreshed = waitForLog('Return setting is off');
    await retry();
    await refreshed;
    assert.equal(submissions, 3, 'stale disabled button: reload canonical plugin and submit once');
    const prompts = [];
    page.on('dialog', async dialog => {
      prompts.push(dialog.message());
      if (prompts.length === 1) await dialog.accept(); else await dialog.dismiss();
    });
    const configure = () => page.evaluate(() => menus.get('尚香书苑 SXSY: 設定簽到後動作')());
    await configure();
    await configure();
    assert.match(prompts[0], /目前設定：留在簽到頁/);
    assert.match(prompts[1], /目前設定：簽到後返回前一頁/);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('pref')), 'false');
    console.log('PASS: missing or mismatched identities blocked, UID formats match, retry refreshes state and menu follows preference');
  } finally {
    await context.close();
  }
}

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    await testImageCaptcha(browser);
    await testIdentityRetryAndMenu(browser);
    await testConcurrentAccounts(browser);
    await testConcurrentAccounts(browser, true);
    await testNewPlugin(browser);
    for (const mode of ['今日已签', '今日已簽', 'alert']) await testReportedFlow(browser, mode);
    await testReportedFlow(browser, '今日已签', false);
    await testUnrelatedDialogs(browser);
    await testInterruptedReturn(browser);
    await testRestrictedStatusAndObserver(browser);
    await testTimeoutRecheck(browser);
    await testTimeoutRecheck(browser, true);
    await testPersonalRankingLayouts(browser);
    const context = await browser.newContext();
    let signed = false;
    let submissions = 0;
    // Every request is served locally; no live website or account is used.
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, origin);
      if (url.pathname === '/checkin') {
        assert.equal(url.searchParams.get('answer'), '4');
        submissions += 1;
        await new Promise(resolve => setTimeout(resolve, 650));
        signed = true;
        await route.fulfill({contentType: 'text/plain', body: 'ok'});
        return;
      }
      let html;
      if (url.pathname === '/plugin.php') {
        html = signed ? '<p>您的签到排名：31641</p>' : `
          <p>您今天还没有签到</p>
          <a id="JD_sign" href="${signPath}&operation=qiandao&format=text">签到</a>
          <div hidden>签到成功</div><div style="display:none">已签到</div>
          <template>已签到</template><noscript>已签到</noscript>
          <style>/* 签到成功 */</style>
          <script>
            const successMessage = '签到成功';
            document.querySelector('#JD_sign').addEventListener('click', async event => {
              event.preventDefault();
              const answer = prompt('签到验证：20 - 16 = ?');
              setTimeout(() => retryCheckin(), 50);
              await fetch('/checkin?answer=' + encodeURIComponent(answer));
              alert('签到成功');
              // The site reloads shortly after the success alert.
              setTimeout(() => location.reload(), 150);
            });
          </script>`;
      } else {
        html = signed ? '<p>今日已签</p>' : '<p>首页</p>';
      }
      await route.fulfill({contentType: 'text/html; charset=utf-8', body: '<!doctype html><body>' + accountHeader + html + '</body>'});
    });
    await context.addInitScript({content: initialization});
    const page = await context.newPage();
    const navigations = [];
    const logs = [];
    page.on('framenavigated', frame => {
      if (frame === page.mainFrame()) navigations.push(frame.url());
    });
    page.on('console', message => logs.push(message.text()));
    page.on('dialog', dialog => dialog.dismiss());
    const checkedAgain = page.waitForEvent('console', {
      predicate: message => message.text().includes('background check shows already checked in today'),
      timeout: 15000
    });
    await page.goto(origin + '/index.php');
    await checkedAgain;
    assert.equal(submissions, 1);
    assert.equal(page.url(), origin + '/index.php');
    assert.deepEqual(navigations, [origin + '/index.php', origin + signPath, origin + signPath, origin + '/index.php']);
    assert.equal(await page.locator('p').innerText(), '今日已签');
    assert(logs.some(line => line.includes('20 - 16 = ? -> 4')));
    console.log('PASS: inert success text ignored; one submission despite retry; reload returns to source; signed homepage stays');

    const manual = await context.newPage();
    const stayed = manual.waitForEvent('console', {
      predicate: message => message.text().includes('Stay on the manually opened sign-in page'),
      timeout: 5000
    });
    await manual.goto(origin + signPath);
    await stayed;
    assert.equal(manual.url(), origin + signPath);
    assert.equal(await manual.locator('p').innerText(), '您的签到排名：31641');
    assert.equal(submissions, 1);
    console.log('PASS: manually opening the signed ranking page stays there');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
