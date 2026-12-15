# 尚香书苑 SXSY Auto Check-in / 尚香书苑 SXSY 自動簽到油猴腳本

Daily check-in for 尚香书苑. Version 1.6.0 recognizes the `sx_signin:index` link in the account menu and checks the daily button in the background. “已签 6 天” is a streak count. Only the plugin confirms today's status. Older mirrors using `k_misign` are also supported.

尚香书苑每日簽到油猴腳本。1.6.0 會從帳號選單辨識新版 `sx_signin:index` 入口，在背景讀取當日簽到按鈕。「已签 6 天」是連續天數，今日狀態以插件回應為準。仍支援使用 `k_misign` 的舊鏡像。

**圖形驗證碼**　登入後開啟首頁。若今天還沒簽到，腳本會開啟簽到頁並聚焦驗證碼欄位。請看圖輸入 4 碼，填滿後腳本會重新核對帳號與今日狀態，再點擊站方的「立即签到」。不用再按按鈕。看不清楚可以按「换一张」。若輸入錯誤，關閉站方提示後請依新圖重填。腳本不辨識圖片、不保存驗證碼，也不會將驗證碼送至第三方。

**Image verification** — Open the homepage after signing in. When prompted, enter the four characters shown on the site. The script checks the current account and today's status again before clicking the daily button. Use “换一张” to change the image. After an incorrect entry, dismiss the site's alert and enter the new code. The script does not solve images, persist codes or send them to third parties.

## Features / 功能

- Matches SXSY mirror domains with `https://sxsy*.com/*`.
- Checks visible, known check-in controls in the freshly loaded page first. If they do not confirm success, fetches the plugin page with the current account session; signed text or the site's signed-in ranking view keeps the current page from navigating away.
- Does not store daily check-in state. It keeps only a temporary same-tab return URL in `sessionStorage`, so different accounts are still decided independently by the website state.
- Automatic navigation opens the detected plugin only after the background check confirms an unsigned state.
- Reads signed state only from known check-in controls, the success tip, or a complete personal ranking label (`您的签到排名：number`). Arbitrary signed text in posts, titles, or another person's ranking is ignored; raw text is accepted only on the check-in action response page.
- Removes scripts, styles, templates, noscript content, and explicitly hidden elements from background HTML before checking status, so unused success messages cannot mark an account as signed.
- Applies a 12-second timeout to the background response and its body read; a stalled inspection leaves the page usable and releases the retry lock.
- If a submitted check-in is not confirmed within 12 seconds, performs one read-only status recheck with a 4-second limit. Keeps the return destination during that recheck, returns after confirmed success, and never automatically resubmits an uncertain attempt.
- Uses the enabled daily button `#signin-btn` on the new plugin and the `#JD_sign` text-format link on the legacy plugin. Calendar make-up actions are excluded.
- Intercepts native `window.prompt()` at `document-start` and solves simple arithmetic prompts such as `8 - 3 = ?`.
- Configurable post-check-in action: after the website confirms success, return to the page that started check-in after about 0.5 seconds by default, or stay on the sign-in page.
- Provides a Tampermonkey menu command for manual retry.
- Ignores overlapping retries while a check-in or return navigation is in progress. Failed attempts release the lock for another manual retry.
- Manually opening an already-signed ranking page stays there. Automatic return applies to an active check-in flow.
- Keeps the return URL until a top-level non-sign page actually loads. If the site's delayed reload cancels a slow return, the signed page resumes it without submitting check-in again.
- Recognizes the site's short labels `今日已签` / `今日已簽` as well as full signed labels and ranking responses.
- Starts when the DOM is ready and reacts to changes immediately, without fixed startup/button waits; the post-success return delay remains 0.5 seconds.
- Watches check-in controls and their containers instead of the whole page once controls exist. Native success alerts wake the wait immediately; one-second fallback polling covers replaced controls (previously every 100 ms).
- Sends one Windows/Tampermonkey notification after confirmed success. The redundant "clicked" notification is removed; success alerts from this automatic check-in are handled without blocking navigation. Errors and unrelated dialogs remain visible.
- Prevents duplicate instances of version 1.5.7 or later from running in the same page.

- 使用 `https://sxsy*.com/*` 匹配尚香书苑 / SXSY 鏡像網址。
- 優先檢查本次載入頁面中可見的已知簽到元件；未能確認已簽時，再使用目前帳號的 session 背景讀取簽到插件頁。若顯示已簽或站方簽到排名畫面，目前頁面不會跳走。
- 不保存本地「今日已簽」狀態；`sessionStorage` 只暫存同一分頁的返回網址，因此多帳號仍依各自網頁狀態判斷，不會互相誤擋。
- 背景回應明確顯示未簽到才會自動前往對應插件，狀態不明或回到登入頁時留在目前頁面。
- 已簽到狀態只從已知簽到元件、成功提示或完整的個人排名標籤（`您的签到排名：數字`）判斷；文章、標題或他人的已簽文字不算。只有簽到操作回應頁接受原始成功文字。
- 背景 HTML 判斷前會移除程式、樣式、樣板、noscript 與明確隱藏的元素，避免未執行或隱藏的成功訊息造成誤判。
- 背景回應及內容讀取設有 12 秒逾時；檢查卡住時會留在目前頁面並釋放重試鎖定。
- 提交簽到後若 12 秒內未確認，追加一次最多 4 秒的唯讀狀態複查；期間保留返回來源，確認已簽後才返回，不會自動重送結果不明的簽到。
- 新版點擊可用的每日簽到按鈕 `#signin-btn`；舊版使用 `#JD_sign` 的 `operation=qiandao&format=text` 連結。日曆補簽不在操作範圍內。
- 在 `document-start` 先攔截瀏覽器原生 `window.prompt()`，自動解出 `8 - 3 = ?` 這類算術驗證題。
- 可設定簽到後動作：網站確認成功後，預設約 0.5 秒返回啟動簽到的前一頁，也可以改成留在簽到頁。
- Tampermonkey 選單提供手動重試。
- 簽到或返回過程中會忽略重複重試；失敗後可再次手動重試。
- 手動開啟已簽到的排名頁會留在原頁；自動返回只適用於進行中的簽到流程。
- 返回網址保留到最上層的一般頁面真正載入；站方延遲重新整理若打斷較慢的返回請求，已簽到頁可接續返回，不會再次提交簽到。
- 支援站方短版文字 `今日已签` / `今日已簽`，以及完整已簽文字與排名畫面。
- DOM 就緒後立即開始、狀態變動即處理，移除啟動與等待按鈕的固定延遲；確認成功後仍依設定約 0.5 秒返回。
- 找到簽到元件後，只監看元件及其容器，不監看整頁文章；原生成功彈窗會立即喚醒等待，控制項被替換時由每秒一次的備援輪詢捕捉（原為每 100 ms）。
- 成功確認後只發一次 Windows／油猴通知，移除「已點擊」通知；自動簽到的成功彈窗不阻塞返回，錯誤與其他用途的對話框仍正常顯示。
- 同一頁重複載入 1.5.7 以上版本時，只允許一份執行。

## Install / 安裝

1. Install Tampermonkey in Chrome or another Chromium browser.
2. Open the raw userscript URL:
   <https://raw.githubusercontent.com/anlo1220/sxsy-auto-checkin/refs/heads/main/sxsy-auto-checkin.user.js>
3. Tampermonkey should open the install screen. Click **Install**.
4. Disable older generic check-in scripts for SXSY if they also run on the same site.

1. 在 Chrome 或 Chromium 系瀏覽器安裝 Tampermonkey / 油猴。
2. 打開 raw 腳本網址：
   <https://raw.githubusercontent.com/anlo1220/sxsy-auto-checkin/refs/heads/main/sxsy-auto-checkin.user.js>
3. Tampermonkey 會跳出安裝頁，按 **安裝**。
4. 如果你原本有其他通用簽到腳本也會跑在尚香书苑 / SXSY，建議先停用，避免重複點擊或腳本衝突。

## Usage / 使用方式

Existing installations: open the install link above, confirm **Update / Reinstall** in Tampermonkey, and verify version **1.6.0** before reloading open SXSY tabs.

已安裝者：開啟上方安裝連結，在油猴確認 **更新／重新安裝**，核對版本為 **1.6.0** 後重新整理已開啟的尚香书苑分頁。

1. Log in to a 尚香书苑 / SXSY account manually first.
2. Open the SXSY homepage, forum index, or portal index. Search, thread, profile, and other pages do not auto-start check-in.
3. The script checks the current page's known check-in controls, then fetches the plugin page in the background using the current account cookies if needed.
4. If the response is already signed, the browser stays on the current page. Only a clearly unsigned response opens the visible sign-in page.
5. Enter the image code if shown. Older mirrors may show a browser prompt like `签到验证：8 - 3 = ?`. The script answers it automatically.
6. The script waits for `签到成功` / `已签到` in check-in controls, a success alert, or the personal ranking label. If confirmation takes longer than 12 seconds, it rechecks once without clicking again. Only confirmed success starts the default 0.5-second return countdown; failed or still-unknown results stay visible and allow manual retry.
7. Choose **尚香书苑 SXSY: 設定簽到後動作** in Tampermonkey. The dialog shows the current preference.
8. If you need to retry, open Tampermonkey's menu and run **尚香书苑 SXSY: retry check-in now**.

1. 先手動登入尚香书苑 / SXSY 帳號。
2. 打開 SXSY 網站首頁、論壇首頁或門戶首頁。搜尋、文章、個人頁及其他頁面不會自動啟動簽到。
3. 腳本先檢查當前頁面中已知的簽到元件；必要時使用目前帳號 Cookie，在背景取得簽到插件頁並判斷狀態。
4. 如果背景回應已簽到，瀏覽器會留在目前頁面；只有明確未簽到才開啟可見的簽到頁。
5. 若有圖形驗證碼，請自行輸入 4 碼。舊版鏡像可能會跳出瀏覽器原生提示框，例如 `签到验证：8 - 3 = ?`。腳本會自動回傳答案。
6. 腳本會等待簽到元件顯示 `签到成功` / `已签到`、成功彈窗或個人排名標籤；超過 12 秒未確認時只複查一次，不會再點擊。確認後才開始預設 0.5 秒返回倒數，失敗或仍不明的結果會留在畫面上，可手動重試。
7. 從油猴選單開啟 **尚香书苑 SXSY: 設定簽到後動作**，即可查看目前設定並選擇返回或留在簽到頁。
8. 如果要重新嘗試，可從 Tampermonkey 選單執行 **尚香书苑 SXSY: retry check-in now**。

## Multi-account Behavior / 多帳號行為

Before submitting, the script matches the account on the open page to the account in a fresh server response. It prefers profile UIDs and only compares profile names when neither page exposes a UID. If identity is missing or differs, it stops and asks you to reload. Manual retry checks the server again, even on a tab left open overnight.

提交前會比對目前頁面與站方最新回應中的帳號，優先使用個人空間 UID；兩邊都沒有 UID 時，才比對個人空間連結上的帳號名稱。識別不足或不一致時會停止並提示重新整理。分頁即使開著過夜，手動重試仍會重新向站方查詢。

On the same mirror in the same browser profile, overlapping tabs use Web Locks. One tab submits, and the others recheck the current account without resubmitting if the first result is uncertain. After switching accounts, reload old tabs. Without Web Locks, use the site's daily button manually.

同一瀏覽器設定檔、同一鏡像下，多個分頁同時簽到時，由一個分頁提交，其他同帳號分頁只向網站複查。第一個分頁結果不明也不會觸發排隊分頁補送。切換帳號後請重新整理舊分頁。如果瀏覽器不支援 Web Locks，仍可手動點站方簽到按鈕。

The script does not decide from a saved local date, `localStorage`, or stored check-in state. It reads the freshly loaded account controls or fetches the website's sign-in page, and lets the current account response decide whether to navigate and click. This is important when different accounts are used in the same browser profile.

腳本不會用本地日期、`localStorage` 或儲存的簽到狀態判斷是否已簽，而是讀取本次載入的帳號簽到元件，或在背景取得簽到頁，再依目前帳號的回應決定是否跳轉與點擊。這樣同一個瀏覽器 profile 切換不同帳號時，不會因為前一個帳號簽過就誤擋另一個帳號。

## Notes / 注意事項

- This script does not store passwords or cookies.
- It stores the post-check-in return preference and one temporary same-tab return URL. It does not store check-in status.
- You must already be logged in. The script does not automate login.
- Only legacy arithmetic prompts are solved automatically, using simple operations `+`, `-`, `*`, `x`, `X`, or `/`.
- If a prompt is already open before installing or updating the script, close it or refresh the page. The prompt solver only works when loaded before the site calls `window.prompt()`.

- 腳本不保存帳號、密碼或 Cookie。
- 只會保存「簽到後是否返回」偏好，並在同一分頁暫存一次返回網址；不保存簽到狀態。
- 必須先登入網站；腳本不處理登入流程。
- 僅自動解答舊版的 `+`、`-`、`*`、`x`、`X`、`/` 這類簡單算術驗證。
- 如果安裝或更新腳本前，驗證框已經跳出，請先關掉或重新整理頁面。自動解題必須在網站呼叫 `window.prompt()` 前載入才有效。

## File / 檔案

- Userscript: [`sxsy-auto-checkin.user.js`](./sxsy-auto-checkin.user.js)
- Regression check: run `node test-userscript.js`.
- Optional browser check: with Playwright and Chrome available, run `node test-browser.js`. All website requests are fulfilled locally; it does not use your signed-in browser or consume a daily check-in.
- 可選瀏覽器測試：環境已有 Playwright 與 Chrome 時，執行 `node test-browser.js`。所有網站請求均在本機模擬，不使用登入中的瀏覽器，也不消耗每日簽到機會。
- The browser regression includes the site's 900 ms reload while a return response is delayed by 1600 ms, verifies the first navigation is cancelled, then checks arrival at the original page and manual ranking navigation in the same tab.
- 瀏覽器回歸包含站方 900 ms 重新整理與返回頁延遲 1600 ms 的競態，確認第一次導航確實被取消，再驗證成功返回原頁，以及同分頁手動開排名頁不被跳走。
- Additional browser cases verify short signed labels, one notification, duplicate instances, immediate button handling, hidden controls, disabled return, and unrelated dialogs.
- 新增瀏覽器案例涵蓋短版已簽文字、單次通知、重複載入、立即點擊、隱藏元件、關閉返回與無關對話框。
- Version 1.5.7 cases also verify unrelated visible signed text, scoped observers under article mutations, personal ranking layouts, successful timeout recovery, and stalled recheck cleanup without duplicate submissions.
- 1.5.7 回歸另涵蓋可見的無關已簽文字、文章變更不觸發簽到監看、個人排名格式、逾時後成功返回，以及複查卡住時有界結束且不重複提交。
