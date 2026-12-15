// ==UserScript==
// @name         尚香书苑 SXSY Auto Check-in
// @namespace    https://sxsy*.com/
// @version      1.6.0
// @description  尚香书苑每日簽到，圖形驗證碼由本人輸入，填滿後自動核對帳號並簽到。支援 sx_signin 與 k_misign。
// @author       anlo1220
// @include      https://sxsy*.com/*
// @downloadURL  https://raw.githubusercontent.com/anlo1220/sxsy-auto-checkin/refs/heads/main/sxsy-auto-checkin.user.js
// @updateURL    https://raw.githubusercontent.com/anlo1220/sxsy-auto-checkin/refs/heads/main/sxsy-auto-checkin.user.js
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_notification
// @grant        unsafeWindow
// @run-at       document-start
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  if (window.top !== window.self) return;
  const pageWindow = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  if (pageWindow.__sxsyAutoCheckinStarted) return;
  pageWindow.__sxsyAutoCheckinStarted = true;

  const SITE_NAME = '尚香书苑';
  const SCRIPT = `${SITE_NAME} SXSY Auto Check-in`;
  const SIGN_PAGE = '/plugin.php?id=k_misign:sign';
  const NEW_SIGN_PAGE = '/plugin.php?id=sx_signin:index';
  const RETURN_AFTER_SIGN_KEY = 'sxsy:auto-checkin:return-home-after-sign';
  const RETURN_PAGE_KEY = 'sxsy:auto-checkin:return-page';
  const RETURN_AFTER_SIGN_DEFAULT = true;
  const RETURN_AFTER_SIGN_DELAY_MS = 500;
  const WAIT_TIMEOUT_MS = 12000;
  const REQUEST_TIMEOUT_MS = 12000;
  const RECHECK_TIMEOUT_MS = 4000;
  const WAIT_INTERVAL_MS = 1000;
  const CAPTCHA_FIELD = '#signin-captcha input#signin-seccode';
  const CAPTCHA_PROMPT = '請輸入圖形驗證碼，填滿 4 碼後會自動簽到。';
  const STATUS_CONTROLS = '#k_misign_topb, #fx_checkin_b, #JD_sign, #k_misign_sign_tip, #signin-btn';
  const SIGNED_PHRASES = [
    '\u4eca\u65e5\u5df2\u7b7e',
    '\u4eca\u65e5\u5df2\u7c3d',
    '\u5df2\u7b7e\u5230',
    '\u5df2\u7c3d\u5230',
    '\u4eca\u65e5\u5df2\u7b7e\u5230',
    '\u4eca\u65e5\u5df2\u7c3d\u5230',
    '\u4eca\u5929\u5df2\u7b7e\u5230',
    '\u4eca\u5929\u5df2\u7c3d\u5230',
    '\u60a8\u4eca\u5929\u5df2\u7b7e\u5230',
    '\u60a8\u4eca\u5929\u5df2\u7c3d\u5230',
    '\u60a8\u7684\u7b7e\u5230\u6392\u540d',
    '\u7b7e\u5230\u6210\u529f',
    '\u7c3d\u5230\u6210\u529f'
  ];
  const UNSIGNED_PHRASES = [
    '\u60a8\u4eca\u5929\u8fd8\u6ca1\u6709\u7b7e\u5230',
    '\u60a8\u4eca\u5929\u9084\u6c92\u6709\u7c3d\u5230',
    '\u8fd8\u6ca1\u6709\u7b7e\u5230',
    '\u9084\u6c92\u6709\u7c3d\u5230'
  ];

  let checkinConfirmed = false;
  let checkinAttempted = false;
  let running = false;
  let navigationPending = false;
  let signedStateListener;
  let accountWarningShown = false;
  let captchaInput;
  let captchaHint;

  // A return is complete only when a non-sign document actually loads.
  if (!isSignPage()) {
    const returnPage = readReturnPage();
    clearReturnPage();
    if (returnPage === location.href) log('Return page loaded.');
  }

  installDialogHooks();
  registerMenuCommands();

  function registerMenuCommands() {
    GM_registerMenuCommand('尚香书苑 SXSY: retry check-in now', () => run(true));

    GM_registerMenuCommand(
      '尚香书苑 SXSY: 設定簽到後動作',
      configureReturnAfterSign
    );
  }

  function log(message, detail) {
    if (detail === undefined) {
      console.info(`[${SCRIPT}] ${message}`);
      return;
    }
    console.info(`[${SCRIPT}] ${message}`, detail);
  }

  function notify(text) {
    try {
      GM_notification({ title: SCRIPT, text, timeout: 4500 });
    } catch (_) {
      log(text);
    }
  }

  function shouldReturnAfterSign() {
    return Boolean(GM_getValue(RETURN_AFTER_SIGN_KEY, RETURN_AFTER_SIGN_DEFAULT));
  }

  function configureReturnAfterSign() {
    const current = shouldReturnAfterSign();
    const enabled = window.confirm(
      `${SITE_NAME} 簽到後要返回前一頁嗎？\n\n` +
      `目前設定：${current ? '簽到後返回前一頁' : '留在簽到頁'}\n\n` +
      '按「確定」= 簽到後返回前一頁\n' +
      '按「取消」= 留在簽到頁'
    );
    GM_setValue(RETURN_AFTER_SIGN_KEY, enabled);
    notify(`簽到後動作：${enabled ? '返回前一頁' : '留在簽到頁'}`);
  }

  function solveArithmeticPrompt(message) {
    const text = String(message || '').replace(/\s+/g, ' ');
    const match = text.match(/(-?\d+)\s*([+\-xX*/])\s*(-?\d+)\s*=/);
    if (!match) return null;

    const left = Number(match[1]);
    const op = match[2];
    const right = Number(match[3]);
    let answer = null;

    if (op === '+') answer = left + right;
    if (op === '-') answer = left - right;
    if (op === 'x' || op === 'X' || op === '*') answer = left * right;
    if (op === '/' && right !== 0) answer = left / right;

    return Number.isFinite(answer) ? String(answer) : null;
  }

  function installDialogHooks() {
    if (pageWindow.__sxsyPromptSolverInstalled) return;
    pageWindow.__sxsyPromptSolverInstalled = true;

    const originalPrompt = pageWindow.prompt.bind(pageWindow);
    pageWindow.prompt = function sxsyPrompt(message, defaultValue) {
      const answer = isSignPage() && /签到|簽到/.test(String(message))
        ? solveArithmeticPrompt(message) : null;
      if (answer !== null) {
        log(`Solved sign-in prompt: ${message} -> ${answer}`);
        return answer;
      }
      return originalPrompt(message, defaultValue);
    };

    const originalAlert = pageWindow.alert.bind(pageWindow);
    pageWindow.alert = function sxsyAlert(message) {
      const text = String(message || '');
      if (isSignPage() && checkinAttempted && SIGNED_PHRASES.some((phrase) => text.includes(phrase))) {
        checkinConfirmed = true;
        log('Check-in success alert received.');
        if (signedStateListener) signedStateListener();
        return;
      }
      return originalAlert(message);
    };
  }

  function isLoginPage() {
    return /member\.php\?.*mod=logging/.test(location.href) ||
      /action=login/.test(location.href) ||
      document.querySelector('input[name="username"], input[name="password"]');
  }

  function isSignUrl(url) {
    return ['/plugin.php', '/plugin.php/'].includes(url.pathname) &&
      ['k_misign:sign', 'sx_signin:index'].includes(url.searchParams.get('id'));
  }

  function signPagePath() {
    if (new URL(location.href).searchParams.get('id') === 'sx_signin:index') return NEW_SIGN_PAGE;
    const links = document.querySelectorAll('#um a[href*="sx_signin"]');
    return Array.from(links).some(link => {
      const url = new URL(link.href);
      return url.origin === location.origin && isSignUrl(url) && url.searchParams.get('id') === 'sx_signin:index';
    }) ? NEW_SIGN_PAGE : SIGN_PAGE;
  }

  function isSignPage() {
    return isSignUrl(new URL(location.href));
  }

  function isCheckinActionPage() {
    const params = new URLSearchParams(location.search);
    return isSignPage() && params.get('id') === 'k_misign:sign' &&
      params.get('operation') === 'qiandao' && params.get('format') === 'text';
  }

  function isAutoStartPage() {
    const mod = (new URLSearchParams(location.search).get('mod') || '').toLowerCase();
    return ['/', '/index.php', '/forum.php', '/portal.php'].includes(location.pathname) && (!mod || mod === 'index');
  }

  function pageHtml() {
    return document.body ? document.body.innerHTML : '';
  }

  function elementIsVisible(element) {
    if (!element) return false;
    if (element.ownerDocument === document && element.isConnected &&
        (!element.getClientRects().length || window.getComputedStyle(element).visibility === 'hidden' ||
          element.closest('[hidden], [aria-hidden="true"]'))) return false;
    return true;
  }

  function elementShowsSignedState(element) {
    if (!elementIsVisible(element)) return false;
    const renderedText = typeof element.innerText === 'string'
      ? element.innerText
      : element.textContent;
    const values = [
      renderedText,
      element.getAttribute && element.getAttribute('alt'),
      element.getAttribute && element.getAttribute('title'),
      element.getAttribute && element.getAttribute('aria-label')
    ].filter(Boolean);
    return SIGNED_PHRASES.some((phrase) => values.some((value) => value.includes(phrase)));
  }

  function documentShowsSignedState(doc) {
    const status = doc.querySelector('#signin-status-text');
    if (elementIsVisible(status) && /^今日已[签簽]到$/.test(status.textContent.trim())) return true;
    const modernButton = doc.querySelector('button#signin-btn');
    if (modernButton) return elementShowsSignedState(modernButton);
    if (Array.from(doc.querySelectorAll(STATUS_CONTROLS)).some(elementShowsSignedState)) return true;
    if (doc.querySelector('#JD_sign[href*="operation=qiandao"][href*="format=text"]')) return false;
    // The signed ranking view has no action link; accept only its complete personal label.
    const personalRank = /^\s*您的[签簽]到排名\s*[:：]\s*\d+\s*$/;
    return [doc.body, ...doc.querySelectorAll('p, div, span, li, td, th, strong')].some((element) =>
      elementIsVisible(element) && (
        (element !== doc.body && personalRank.test(element.textContent || '')) ||
        Array.from(element.childNodes || []).some((node) => node.nodeType === 3 && personalRank.test(node.textContent))
      )
    );
  }

  function knownControlShowsSignedState() {
    return Array.from(document.querySelectorAll('#k_misign_topb, #fx_checkin_b, #JD_sign'))
      .some(elementShowsSignedState);
  }

  function pageShowsAlreadySigned() {
    if (checkinConfirmed) return true;
    if (isCheckinActionPage()) return elementShowsSignedState(document.body);
    return documentShowsSignedState(document);
  }

  function removeNonRenderedNodes(doc) {
    doc.querySelectorAll('script, style, template, noscript, [hidden], [aria-hidden="true"]')
      .forEach((node) => node.remove());
    doc.querySelectorAll('[style]').forEach((node) => {
      const style = node.getAttribute('style') || '';
      if (/(^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)/i.test(style)) {
        node.remove();
      }
    });
  }

  function documentShowsNotSigned(doc) {
    return Boolean(findSignPageButton(doc)) ||
      Array.from(doc.querySelectorAll(STATUS_CONTROLS)).some((element) => elementIsVisible(element) &&
        UNSIGNED_PHRASES.some((phrase) => (element.textContent || '').includes(phrase))
      );
  }

  function pageShowsNotSigned() {
    return documentShowsNotSigned(document);
  }

  async function fetchSignPageState(timeoutMs = REQUEST_TIMEOUT_MS) {
    let timeoutId;
    let controller;
    try {
      const AbortControllerCtor = typeof AbortController === 'function' ? AbortController : null;
      controller = AbortControllerCtor ? new AbortControllerCtor() : null;
      const options = {
        cache: 'no-store',
        credentials: 'same-origin'
      };
      if (controller) options.signal = controller.signal;

      const request = fetch(`${location.origin}${signPagePath()}`, options);
      const timeout = new Promise((_, reject) => {
        timeoutId = window.setTimeout(() => {
          if (controller) controller.abort();
          reject(new Error('Sign-in page inspection timed out.'));
        }, timeoutMs);
      });
      const response = await Promise.race([request, timeout]);
      if (!response.ok) return 'unknown';

      const html = await Promise.race([response.text(), timeout]);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      // Detached DOM innerText includes unexecuted scripts and hidden content.
      removeNonRenderedNodes(doc);
      if (/member\.php\?.*mod=logging|action=login/.test(response.url || '') ||
          doc.querySelector('input[name="username"], input[name="password"]')) return 'login';
      const displayedAccount = accountKey(document);
      if (!displayedAccount || displayedAccount !== accountKey(doc)) {
        log('Account changed or unavailable. Reload the page to use the current account.');
        if (!accountWarningShown) notify('無法確認目前帳號，請重新整理頁面後再簽到。');
        accountWarningShown = true;
        return 'unknown';
      }
      if (documentShowsSignedState(doc)) return 'signed';
      if (documentShowsNotSigned(doc)) return hasCaptcha(doc) ? 'captcha' : 'unsigned';
    } catch (error) {
      if (error && error.message === 'Sign-in page inspection timed out.') {
        log('Background sign-in inspection timed out.', error);
      } else {
        log('Could not inspect the sign-in page in the background.', error);
      }
    } finally {
      if (timeoutId !== undefined && typeof window.clearTimeout === 'function') {
        window.clearTimeout(timeoutId);
      }
    }
    return 'unknown';
  }

  function findSignPageButton(doc = document) {
    const button = doc.querySelector('button#signin-btn');
    if (button) {
      return elementIsVisible(button) && !button.disabled &&
        /^(?:立即|今日|点击|點擊)?[签簽]到$/.test(button.textContent.trim()) ? button : null;
    }
    const link = doc.querySelector('#JD_sign[href*="operation=qiandao"][href*="format=text"]');
    return elementIsVisible(link) ? link : null;
  }

  function hasAnyCheckinLink() {
    return Boolean(document.querySelector('a[href*="operation=qiandao"], #fx_checkin_b[src*="mini.gif"]'));
  }

  function waitFor(check) {
    return new Promise((resolve) => {
      const immediate = check();
      if (immediate) { resolve(immediate); return; }
      const started = Date.now();
      let observer;
      const inspect = () => {
        const result = check();
        if (result || Date.now() - started >= WAIT_TIMEOUT_MS) {
          clearInterval(timer);
          if (observer) observer.disconnect();
          signedStateListener = undefined;
          resolve(result);
        }
      };
      signedStateListener = inspect;
      // Observe check-in controls, not unrelated forum content. Slow polling covers replacements.
      const timer = setInterval(inspect, WAIT_INTERVAL_MS);
      if (typeof MutationObserver === 'function' && document.body) {
        observer = new MutationObserver(inspect);
        const targets = new Set(Array.from(document.querySelectorAll(STATUS_CONTROLS)).map((element) =>
          element.parentElement && element.parentElement !== document.body ? element.parentElement : element
        ));
        if (targets.size) {
          targets.forEach((target) => observer.observe(target, {
            childList: true, subtree: true, characterData: true, attributes: true
          }));
        } else {
          // Bootstrap only while the plugin has not inserted its controls yet.
          observer.observe(document.body, { childList: true, subtree: true });
        }
      }
    });
  }

  async function waitForButton() {
    await waitFor(() => findSignPageButton() || pageShowsAlreadySigned());
    return findSignPageButton();
  }

  function goToSignPage() {
    if (isSignPage()) return;
    rememberReturnPage(location.href);
    navigationPending = true;
    log(`${SITE_NAME}: opening sign-in plugin page to detect this account's current state.`);
    location.assign(`${location.origin}${signPagePath()}`);
  }

  function rememberReturnPage(url) {
    try {
      sessionStorage.setItem(RETURN_PAGE_KEY, url);
    } catch (_) {
      log('Could not remember the return page. Homepage fallback will be used.');
    }
  }

  function readReturnPage() {
    try {
      const url = new URL(sessionStorage.getItem(RETURN_PAGE_KEY));
      if (url.origin === location.origin && !isSignUrl(url)) return url.href;
    } catch (_) {
      // Missing, invalid, or inaccessible storage is not an active return flow.
    }
    return '';
  }

  function clearReturnPage() {
    try {
      sessionStorage.removeItem(RETURN_PAGE_KEY);
    } catch (_) {
      log('Could not clear the remembered return page.');
    }
  }

  function resolveReturnPage() {
    const stored = readReturnPage();
    for (const candidate of [stored, document.referrer]) {
      try {
        const url = new URL(candidate);
        if (url.origin === location.origin && !isSignUrl(url)) return url.href;
      } catch (_) {
        // Ignore missing or invalid return URLs.
      }
    }
    return `${location.origin}/`;
  }

  function returnAfterSign() {
    if (navigationPending) return;
    const storedReturnPage = readReturnPage();
    if (!checkinAttempted && !isCheckinActionPage() && !storedReturnPage) {
      log('Already checked in. Stay on the manually opened sign-in page.');
      return;
    }
    const returnPage = storedReturnPage || resolveReturnPage();
    if (!shouldReturnAfterSign()) {
      clearReturnPage();
      log('Return setting is off. Stay on the sign-in page after success.');
      return;
    }

    rememberReturnPage(returnPage);
    navigationPending = true;
    window.setTimeout(() => {
      // The site's delayed reload can cancel this request before it commits.
      log(`${SITE_NAME}: requesting return to ${returnPage}`);
      location.replace(returnPage);
    }, RETURN_AFTER_SIGN_DELAY_MS);
  }

  function skipClick(reason) {
    log(reason);
  }

  async function run(force = false) {
    if (running || navigationPending) return;
    running = true;
    checkinAttempted = false;
    checkinConfirmed = false;
    try {
      await runCheckin(force);
    } catch (error) {
      navigationPending = false;
      log('Check-in stopped because of an error.', error);
      notify('SXSY check-in was not confirmed.');
    } finally {
      running = false;
      // Human input can take arbitrarily long. Keep the original destination across attempts.
      if (!navigationPending && !captchaInput) clearReturnPage();
    }
  }

  async function runCheckin(force) {
    if (isLoginPage()) {
      log('Login page detected. Sign in manually first, then open the site again.');
      return;
    }

    if (force && isSignPage()) {
      await withSubmitLock(true);
      return;
    }

    if (isCheckinActionPage()) {
      if (pageShowsAlreadySigned()) {
        log('Check-in success response detected.');
        returnAfterSign();
      } else {
        log('Check-in response did not confirm success. Stay on the response page.');
      }
      return;
    }

    if (!isSignPage()) {
      if (!force && !isAutoStartPage()) {
        skipClick('Non-start page detected. Skip automatic sign-in navigation.');
        return;
      }

      if (!force && knownControlShowsSignedState()) {
        skipClick(`${SITE_NAME}: current account's check-in control shows already checked in today.`);
        return;
      }

      const signState = await fetchSignPageState();
      if (signState === 'signed') {
        skipClick(`${SITE_NAME}: background check shows already checked in today.`);
        return;
      }
      if (signState === 'login') {
        log('Background check reached the login page. Sign in manually first.');
        return;
      }
      if (signState !== 'unsigned' && signState !== 'captcha') {
        log('Background check could not determine sign-in state. Stay on the current page.');
        return;
      }

      goToSignPage();
      return;
    }

    if (pageShowsAlreadySigned()) {
      log(`${SITE_NAME}: page shows already checked in today.`);
      returnAfterSign();
      return;
    }

    const button = await waitForButton();
    if (pageShowsAlreadySigned()) {
      log(`${SITE_NAME}: page changed to already checked in.`);
      returnAfterSign();
      return;
    }

    if (!button) {
      if (!hasAnyCheckinLink() && !/operation=qiandao/.test(pageHtml())) {
        skipClick('No check-in link found. Skip clicking.');
      } else {
        log('Check-in button #JD_sign not found within timeout.');
      }
      return;
    }

    if (!pageShowsNotSigned()) {
      log('Current page does not clearly show an unsigned state. Skip clicking.');
      return;
    }

    await withSubmitLock(false);
  }

  function hasCaptcha(doc) {
    return Boolean(doc.querySelector('#signin-captcha, #signin-seccode, #signin-seccode-img'));
  }

  function completeCode(input) {
    return input.maxLength === 4 && /^\S{4}$/.test(input.value);
  }

  function prepareCaptcha(input) {
    if (captchaInput === input) return;
    captchaInput = input;
    captchaHint?.remove();
    captchaHint = document.createElement('small');
    captchaHint.setAttribute('role', 'status');
    captchaHint.textContent = CAPTCHA_PROMPT;
    input.closest('#signin-captcha').after(captchaHint);
    input.addEventListener('input', event => {
      if (!event.isTrusted || event.isComposing) return;
      captchaHint.textContent = CAPTCHA_PROMPT;
      if (completeCode(input)) run(true);
    });
  }

  async function withSubmitLock(manual) {
    const locks = window.navigator?.locks;
    if (!locks) {
      log('Web Locks unavailable. Use the site button for manual check-in.');
      return;
    }
    // Wait outside Web Locks. Never submit a blank or browser-restored value on page load.
    let entry;
    if (hasCaptcha(document) && !pageShowsAlreadySigned() && findSignPageButton()) {
      const input = document.querySelector(CAPTCHA_FIELD);
      if (!elementIsVisible(input) || input.disabled || input.readOnly || input.maxLength !== 4) {
        log('Unrecognized verification field. Use the site button manually.');
        return;
      }
      prepareCaptcha(input);
      if (!manual || !completeCode(input)) {
        input.focus();
        return;
      }
      entry = { input, value: input.value, image: document.querySelector('#signin-seccode-img')?.src };
      captchaHint.textContent = '正在核對帳號與簽到狀態，請稍候。';
    }
    // A second tab for this account stays read-only even if the first result is uncertain.
    await locks.request('sxsy:auto-checkin:account:' + accountKey(document), {ifAvailable:true}, owner =>
      locks.request('sxsy:auto-checkin:submit', () => checkBeforeSubmit(Boolean(owner), manual, entry))
    );
  }

  function accountKey(doc) {
    const profile = doc.querySelector('#um a[title="访问我的空间"], #um a[title="訪問我的空間"]');
    const avatar = doc.querySelector('#um .avt a[href]');
    for (const link of [profile, avatar, doc.querySelector('#um .vwmy > a[href]')]) {
      const href = link?.getAttribute('href');
      if (!href) continue;
      let url;
      try { url = new URL(href, location.href); } catch (_) { continue; }
      if (url.origin !== location.origin) continue;
      const uid = url.pathname === '/home.php' && url.searchParams.get('mod') === 'space'
        ? url.searchParams.get('uid') : /^\/space-uid-(\d+)\.html$/.exec(url.pathname)?.[1];
      if (/^[1-9]\d*$/.test(uid)) return 'uid:' + uid;
    }
    const name = profile?.textContent.trim();
    return name ? 'name:' + name : '';
  }

  async function checkBeforeSubmit(maySubmit, manual, entry) {
    const state = await fetchSignPageState();
    if (state === 'signed') {
      log('Already signed at submission check.');
      captchaHint?.remove();
      returnAfterSign();
    } else if ((state === 'unsigned' || state === 'captcha') && maySubmit) {
      const button = findSignPageButton();
      if (manual && !entry && (!button || pageShowsAlreadySigned() || isCheckinActionPage())) {
        // The server is unsigned but this tab still has the old controls.
        navigationPending = true;
        location.replace(location.origin + signPagePath());
        return;
      }
      if (entry || state === 'captcha' || hasCaptcha(document)) {
        // The user may edit the code or request a new image during the account check.
        if (!entry || state !== 'captcha' || !button ||
            entry.input !== document.querySelector(CAPTCHA_FIELD) ||
            !elementIsVisible(entry.input) || entry.input.disabled || entry.input.readOnly || !completeCode(entry.input) ||
            entry.input.value !== entry.value || entry.image !== document.querySelector('#signin-seccode-img')?.src) {
          log('Verification changed. Skip this attempt.');
          if (entry) captchaHint.textContent = CAPTCHA_PROMPT;
          return;
        }
      }
      if (pageShowsAlreadySigned()) returnAfterSign();
      else if (button) await submitAndConfirm(button, entry?.input);
    } else {
      log('No submission: account busy or status unconfirmed.');
      if (entry) captchaHint.textContent = '未送出簽到。請確認帳號後重新整理頁面。';
    }
  }

  async function submitAndConfirm(button, input) {
    log('Clicking daily check-in control.');
    if (!readReturnPage()) rememberReturnPage(resolveReturnPage());
    checkinAttempted = true;
    if (input) captchaHint.textContent = '正在簽到，請稍候。';
    button.click();
    // sx_signin disables the button synchronously, then re-enables it on error.
    const watchRetry = input && button.disabled;
    let signed = await waitFor(() => pageShowsAlreadySigned() ||
      (watchRetry && !button.disabled && 'retry'));
    if (signed === 'retry') {
      log('Sign-in button re-enabled. Waiting for user input.');
      captchaHint.textContent = '尚未確認簽到，請重新輸入 4 碼驗證碼。';
      input.focus();
      input.select();
      return;
    }
    if (!signed) {
      log('Confirmation timed out. Rechecking current account state once without submitting again.');
      const state = await fetchSignPageState(RECHECK_TIMEOUT_MS);
      signed = state === 'signed' || pageShowsAlreadySigned();
    }
    if (signed) {
      checkinConfirmed = true;
      captchaHint?.remove();
      notify('尚香书苑：簽到成功');
      returnAfterSign();
    } else {
      log('Check-in was clicked, but the page did not confirm success. Stay on the sign-in page.');
      if (input) captchaHint.textContent = '無法確認簽到結果，請重新整理頁面查看。';
      notify('SXSY check-in was not confirmed.');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => run(false), { once: true });
  } else {
    run(false);
  }
})();
