# Binance + OKX + YouTube + Twitch Live for AngelLive

2026-12-03 OKX 1.2.11：修正播放失敗。OKX 自 2026-10-15 起把播放資訊接口（`/livestream/v1/info`）改為回傳 base64 加密內容，舊版插件因此報 `INVALID_RESPONSE`、無法取得播放地址（12-03 實測 1.2.10 仍失敗）。新版按 OKX 網頁端相同方式解密（金鑰由回應標頭 `x-response-authorization`、`x-response-time` 推出，AES-256-CBC、IV 全 0），以純 JS 實作，只在非 JSON 且帶上述標頭的回應才嘗試；目錄取樣收到 429 限流即停止。另外，上游的「HLS 自動」（`abr.m3u8`）在 12-03 實測的 3 個直播間、2 個 CDN 全部 404，原本排在第一位，改排到所有畫質最後，預設改為 HLS 超清；其他固定畫質的 HLS 清單與 FLV 皆可讀取。Apple TV 實機尚待驗證。Binance、Twitch、YouTube 不變。

2026-11-26 審查修復：Binance 1.2.14 嚴格按每次請求前的剩餘時間執行收藏查詢，並保留並行目錄的成功頁；OKX 1.2.10 逐一驗證同主播的場次，避免舊場擋住新場播放／彈幕，無回應的歷史訊息請求每 10 秒重試原序號；YouTube 1.0.2 下播回應缺少資料時保留收藏標題、主播、頻道 ID 和封面。Twitch 正式版與測試版不變。

新回歸：`node --test tests/review-regressions.test.mjs`；完整測試：`node --test tests/*.test.mjs`。回歸覆蓋慢回應總預算、單頁／單候選失敗、同批空頁、OKX 舊場與新場、歷史請求未回應與恢復、YouTube 缺失資料與冷啟動身分。測試使用實際插件與模擬 HTTP／時鐘，不代表已完成 Apple TV 實機或真實解碼驗證。

2026-11-06 Binance 1.2.13：修正主播開新場次後，收藏、播放與彈幕仍停在舊場次「回放」。實測主播「小二哥哥68」新場次正在直播且串流正常，但不在直播目錄（112 個房間）中，插件只靠目錄找新場次，因此退回舊房間的 MP4 回放。現先查主播個人頁的最新場次 `contentId`（個人頁的 `isLive` 對在播房間也可能是 false，故只作線索），再以房間詳情確認在播；查不到時仍回落到目錄掃描。另外，收藏的目錄掃描改為每批 4 頁並行，下播主播的狀態載入由約 5 秒降至約 1 秒。Apple TV 實機尚待驗證。

2026-10-13 收藏「全部未知」回歸修復：Binance 1.2.12、OKX 1.2.9。上一版每次狀態請求僅 3 秒，稍慢的有效回應會被當成查詢失敗；現在每次最多 8 秒、整個收藏查詢預算 16 秒。新場次目錄補查失敗時保留**本次已確認**的房間狀態，未取得任何有效狀態才顯示未知，仍不採用舊的快取直播狀態。同批收藏共用短期的目錄分頁查詢，候選房間仍需重新向狀態接口確認；OKX 合併匿名 token 取得，減少並行重複請求。

測試包含模擬 4 秒有效回應、已確認下播後目錄失敗、並行收藏共享查詢、重複分頁、完整失敗保持未知、恢復後在播及新場次追蹤。官方接口抽查使用插件實際的超時值；未控制使用者 Apple TV 或新加坡出口，不能把全部未知直接判定成地區限制。其餘三個插件不變。

2026-10-13 收藏狀態刷新修復：Binance 1.2.11、OKX 1.2.8、Twitch 1.2.1、Twitch 測試版本 0.2.1、YouTube 1.0.1。新查詢失敗時返回 `3`（未知），保留可取得的主播資料，不再把舊的直播中當成本次確認結果。Binance／OKX 收藏查詢使用 12 秒流程預算、每次請求最多 3 秒，目錄只作新場次發現線索，需重新查狀態確認；Twitch／YouTube 狀態請求最多 5 秒。Twitch 測試版收藏不等待標題翻譯，只套用已有翻譯快取。刷新插件後，再刷新收藏。

回歸涵蓋快取在播→接口失敗→未知、明確下播、下一次恢復、缺少狀態、冷啟動追蹤新場次與查詢預算。官方接口實測 Binance／OKX 在播與 Twitch 在播／下播狀態；Apple TV 實機尚待驗證。若宿主完全無法執行插件回調，仍可能保留上次狀態，無法僅靠插件更新改變宿主行為。

2026-10-02 OKX 1.2.7 HLS 相容性更新：播放提示改為官方契約的 `latencyMode: standard`，HLS 優先 `avPlayer`、備援 `mePlayer`，FLV 使用 `mePlayer`，取代舊的 `normal/avplayer/mpv/ijk` 值。Binance 1.2.9 已使用相同 HLS 核心順序，本輪不改其播放或彈幕。這是核心選擇修正，不是保證消除所有卡頓；Apple TV 2.0.0（24）尚未實機驗證。

本輪上游採樣：Binance 房間 `46616480023866` 共 12 次清單／分片採樣，12 個不同序號、0 次失敗，窗口約 2.885–2.973 秒；不等同連續解碼測試。OKX 在播放解析階段回報 `INVALID_RESPONSE`，未進入 HLS 分片檢查，不能宣稱 OKX 實網流暢度通過。兩平台與 YouTube／Twitch 契約測試及打包校驗通過。

HLS 診斷：`node scripts/smoke-hls.mjs binance` 或 `node scripts/smoke-hls.mjs okx`，可附加房間 ID 與採樣次數（預設 12，間隔 10 秒）。檢查清單序號、可用窗口及最新完整分片下載；不保存影音、不輸出簽名 URL。每次 curl 為新連線，下載時間不能等同播放器持續吞吐量或使用者家中網路；此檢查也不驗證解碼、音畫同步或實機緩衝。HLS 緩衝策略由宿主控制，不偽造上游清單或不存在的 buffer 參數。更新後選 HLS 連續觀看 10 分鐘，若能查看核心資訊，確認為 AVPlayer；仍卡頓時記錄核心、清晰度、發生時間再比較，避免把格式切換當成核心切換。

2026-10-05 Binance 1.2.10：直播預設改用 FLV，HLS 降為備用。實測 Binance 直播 HLS 清單固定只有 3 個約 1 秒的分片（`TARGETDURATION:1`，窗口不足 3 秒，遠低於 HLS 建議的 6 個分片），播放器沒有緩衝餘量，網路稍有抖動就掉出窗口，這是 AVPlayer 與 ME 都會週期性卡頓的原因，插件無法改變上游清單。同一房間的 FLV 連續 20 秒下載穩定約 1.9 Mbps。此結論來自接口實測，尚未在 Apple TV 實機驗證 FLV 的觀感。

2026-10-05 Twitch 1.2.0：改用官方遊戲／內容分類，移除全站熱門及中文獨立分類；播放與彈幕不變。

2026-10-02 Binance 1.2.9 穩定性更新：聊天請求偶發失敗時不再中斷彈幕並自動退避（3→最長 30 秒）；聊天室改用 zh-TW 並優先顯示原文；修正無序號訊息與首幀前舊訊息重複顯示；彈幕時鐘 WebSocket 改用 `stream.binance.com:443`；收藏的原房間正在直播時直接使用，不再每次掃描整份目錄；分享連結只接受 `binance.com` 網域。播放設定（含 1.2.8 的 AVPlayer 優先）不變。

2026-09-26 Binance 1.2.8 播放對照測試：直播 HLS 優先使用 AVPlayer，ME 作備援。FLV、回放、目錄、彈幕及其他平台不變。刷新訂閱並更新插件後，退出直播間再選 HLS，連續觀看至少 10 分鐘；若播放器資訊可見，確認實際使用 AVPlayer。宿主可能忽略提示或回退 ME，僅更新成功不代表已切換核心。此版尚未完成 Apple TV 實機驗證，不宣稱已解決卡頓。需要回退時可手動安裝保留的 `dist/binance-1.2.7.zip`。

這個專案包含四個獨立的 AngelLive 原生插件包：

- `binance`：Binance Square Live
- `okx`：OKX Orbit Live
- `youtube-tw`：YouTube 台灣直播（免登入實驗版）
- `twitch-live`：Twitch 官方遊戲／內容分類與匿名聊天室（免登入實驗版）

皆使用 `globalThis.LiveParsePlugin` API v1，不是瀏覽器擴充套件，也不是 Codex 插件。

## 直接安裝

目前公開 source index：

```text
https://raw.githubusercontent.com/X1-1U/angellive-binance-okx/main/dist/source.json
```

在已安裝 AngelLive 的裝置開啟以下 deep link，可加入這四個平台：

```text
angellive://install-source?source=https%3A%2F%2Fraw.githubusercontent.com%2FX1-1U%2Fangellive-binance-okx%2Fmain%2Fdist%2Fsource.json
```

若只想加入單一平台，可使用 [`dist/install-binance.txt`](dist/install-binance.txt) 或 [`dist/install-okx.txt`](dist/install-okx.txt) 內的連結。

YouTube 獨立訂閱源（也已包含在原有總訂閱源）：

```text
https://raw.githubusercontent.com/X1-1U/angellive-binance-okx/main/dist/source-youtube-tw.json
```

## YouTube 免登入版

- 繁體中文 `hl=zh-TW`、地區 `gl=TW`，以台灣直播搜尋作推薦；新聞、遊戲、音樂、即時影像分類，每類最多合併三頁並依觀眾數排序。這不是個人化首頁，也不能保證主播位於台灣，更不是台灣代理節點。
- 即時查詢公開播放器返回的 HLS，支援自動畫質與可用分辨率；只播放正在直播的影片，不把回放／預告冒充直播。串流在裝置上即時解析，不把會過期的播放 URL 寫進訂閱源。
- 公開聊天室以 continuation 持續輪詢並去重，顯示文字、付費文字與部分會員訊息；只讀不發言。採用網站預設聊天室篩選，不保證所有被網站過濾／刪除的留言可見。
- 不需 YouTube 登入、Cookie、API key、伺服器或第三方代理。會員、年齡限制、地區限制、機器人驗證、未提供公開 HLS 或已關閉聊天室的房間不支援，會顯示明確錯誤。
- 分享添加支援 `youtube.com/watch?v=...`、`youtube.com/live/...`、`youtu.be/...` 和影片 ID。收藏對應本次影片；主播換新影片開播時需重新添加，暫不自動追蹤頻道。
- 請使用支援 `http_polling` 與 `plugin_js_v1` 定時回調的新版 AngelLive。以官方倉庫提交 `295f7dc7d36e9a9ba288a43185eff3d6ea53835f` 的協議實作；未在使用者 Apple TV／iPhone 上做端到端驗證。

2026-09-18 網路實測：台灣列表、寰宇／中天／TVBS 直播取得多畫質 HLS；持續分片檢查超過 1 分鐘，播放清單持續前進且分片 HTTP 200；中天與 TVBS 在初始歷史之後仍收到新增聊天室訊息。這是接口／分片測試，不等同於保證所有裝置長時間播放無卡頓。需要重新測試時：

```sh
node tests/youtube-contract.test.mjs
node scripts/smoke-youtube.mjs VIDEO_ID
```

實測腳本不儲存影片、不發送留言，只丟棄分片內容並輸出連線統計。

## twitch-live

獨立訂閱源（同時包含在原總訂閱源，既有使用者刷新後安裝即可）：

```text
https://raw.githubusercontent.com/X1-1U/angellive-binance-okx/main/dist/source-twitch-live.json
```

- 使用官方 games 接口返回的遊戲／內容分類，維持接口順序，最多 3 頁、300 類，快取 5 分鐘；每類最多讀取 4 頁、120 個直播頻道，去重後按在線觀眾數排序，房間快取 60 秒。沒有全站熱門或中文獨立分類，不複製登入帳號的個人化推薦；匿名分頁驗證可能使分類或直播數少於上限。
- 2026-09-18 實測中文首頁返回 29 間，第二頁被 Twitch `IntegrityCheckFailed` 拒絕；插件保留已取得的首頁，不繞過驗證。可用頻道搜尋或分享地址補充目錄外主播。
- 搜尋支援中文顯示名稱及英文帳號，取官方搜尋首批結果；分享添加使用 `https://www.twitch.tv/帳號`。可收藏未開播的頻道，之後依同一頻道更新直播狀態；頻道改名需重新添加。不支援回放與剪輯。
- 免登入取得公開 HLS，提供自動畫質及官方回傳的各解析度／僅音訊。**保留官方廣告，不跳過廣告，也不保證無廣告等待畫面**；會員專屬、地區限制或匿名播放被拒絕的房間不支援。
- 匿名 IRC WebSocket 即時文字彈幕，支援 PING/PONG、15 秒保活、跨資料包解析與訊息 ID 去重；斷線／伺服器要求重連時交由新版 AngelLive 重連。無歷史訊息、不發言、不支援第三方圖片表情渲染。
- `Client-ID` 是 Twitch 官網公開客戶端識別；IRC 的 `SCHMOOPIIE` 是匿名訪客協議佔位值，兩者都不是你的帳號密碼或私密 token。插件不需要 API key、Cookie 或帳號權限。
- 匿名接口不是穩定性承諾，Twitch 改版或流量限制可能使插件失效。以官方 [IRC 協議](https://dev.twitch.tv/docs/chat/irc/) 與實測匿名訪客行為實作；播放／聊天未在你的 Apple TV 或 iPhone 上做端到端驗證。

離線契約測試與唯讀網路實測：

```sh
node tests/twitch-contract.test.mjs
node scripts/smoke-twitch.mjs CHANNEL_LOGIN
```

網路測試會在公開聊天室以匿名訪客連線約一分鐘，驗證後續仍有新訊息、直播清單序號持續增加及分片可讀取；不發送聊天內容、不保存影片。

2026-09-18 `kant0211` 實測：5 次直播分片 HTTP 200、清單向前推進、匿名 IRC 已加入；前／後半段分別接收 37／60 條文字訊息。未在使用者裝置上驗證畫面渲染及長時間播放。

## 支援狀態

Binance 1.2.7／OKX 1.2.6：請求語系優先 `zh-TW`，其次 `zh-CN`。Binance 專用目錄會隨 `lang` 改變推薦主播，已由英文切換中文。這是中文優先推薦而非主播國籍或語言的嚴格篩選；OKX 是否依語系改變目錄由上游決定。**語系不是 IP 節點**：台灣出口需要在播放裝置的網路／代理上配置，插件不會偽造台灣 IP。播放與彈幕協議未更動。

2026-09-05：Binance 1.2.6／OKX 1.2.5 擴大目錄分頁，合併去重後按官方觀眾數降序排列。Binance 優先使用在線人數，缺少時才使用觀看數；零人不會誤用累計觀看數。目錄快取 30 秒（再次請求時更新），不改動播放及彈幕協議。公開目錄可能有地區、推薦與權限限制，無法保證涵蓋全站；分享地址添加仍可使用。

| 功能 | Binance Square | OKX Orbit |
|---|---|---|
| 直播目錄 | 多入口合併、近期房間狀態校驗 | 多分頁切片取樣、近期房間狀態校驗 |
| 房間搜尋 | 目前直播；URL／內容 ID | 目前直播；分享碼／URL |
| 房間詳情與狀態 | 支援 | 匿名狀態 API；離線保留基本資料 |
| AngelLive 原生播放 | FLV 直播（預設）／HLS 備用、HLS／MP4 回放 | HLS／FLV、多畫質、雙 CDN |
| 分享連結解析 | 支援 Square audio、replay、audiospace、uni-qr | 支援 stream-room `shareCode` |
| 彈幕／聊天 | 公開 WebSocket 驅動聊天室每 3 秒增量更新，失敗自動退避 | 匿名 WebSocket 即時聊天及最近歷史 |

OKX 的官方直播狀態、聊天與 Web 平台播放資訊都可以透過臨時匿名 token 讀取。本插件只把實際 HLS／FLV 媒體地址交給 AngelLive，不會把官方網頁 URL 偽裝成直播串流。

## 目錄

```text
plugins/binance/           Binance 插件原始碼、manifest、圖示
plugins/okx/               OKX 插件原始碼、manifest、圖示
plugins/youtube-tw/           YouTube 免登入直播與聊天室
plugins/twitch-live/        Twitch 免登入直播與 IRC 彈幕
fixtures/                  契約測試用的精簡 API 回應
tests/plugin-contract.test.mjs
scripts/generate_assets.sh 重新產生各平台固定尺寸圖示
scripts/build.rb           建立 ZIP、SHA-256、source JSON、deep link
scripts/validate.rb        驗證 manifest、圖示尺寸、ZIP 與 checksum
dist/                      可交付成品
```

## 建置與驗證

目前工作區已經包含建置好的成品。重新建置時：

```sh
./scripts/generate_assets.sh
BASE_URL="https://raw.githubusercontent.com/X1-1U/angellive-binance-okx/main/dist" \
SOURCE_URL="https://raw.githubusercontent.com/X1-1U/angellive-binance-okx/main/dist/source.json" \
  ./scripts/build.rb
./scripts/validate.rb
node tests/plugin-contract.test.mjs
node tests/youtube-contract.test.mjs
node tests/twitch-contract.test.mjs
node tests/twitch-test-contract.test.mjs
```

`node` 只用於 mock 契約測試；打包本身只需要 macOS 的 Swift、Ruby 與 `/usr/bin/zip`。

建置會產生：

```text
dist/binance-1.2.14.zip
dist/okx-1.2.11.zip
dist/youtube-tw-1.0.2.zip
dist/twitch-live-1.2.1.zip
dist/twitch-live-test-0.2.1.zip
dist/source.json
dist/source-binance.json
dist/source-okx.json
dist/source-youtube-tw.json
dist/source-twitch-live.json
dist/install-link.txt
dist/install-binance.txt
dist/install-okx.txt
dist/install-youtube-tw.txt
dist/install-twitch-live.txt
```

## 安裝到 AngelLive

AngelLive 的 source index 和 ZIP 都必須放在可直接下載的穩定 HTTPS 網址，且 index 內的 `zipURL` 必須是絕對網址。本倉庫使用 GitHub Raw 提供公開下載。

1. 選定靜態 HTTPS 路徑，例如本倉庫的 `https://raw.githubusercontent.com/X1-1U/angellive-binance-okx/main/dist`。
2. 用相同路徑重新執行建置：

   ```sh
   BASE_URL="https://raw.githubusercontent.com/X1-1U/angellive-binance-okx/main/dist" ./scripts/build.rb
   ```

3. 將 `dist/` 內目前版本的四個 ZIP 與所需的 source JSON 上傳到該路徑，不要在上傳後修改 ZIP。
4. 開啟對應 `install-*.txt` 內的 `angellive://install-source?...` deep link。

未設定 `BASE_URL` 時，建置器會刻意使用 `YOUR-HOST.example` 佔位網址；這份 source JSON 通過格式檢查，但在替換／重建並上傳前不能安裝。

## 技術與風險說明

- Binance 插件使用 Binance Square 現行網頁所用的公開 `/bapi/square` 與 `/bapi/composite` 接口；不需要 API key、交易權限或帳戶 cookie。
- OKX 插件使用 Orbit 網頁的公開直播目錄，並透過臨時匿名 token 讀取 HLS／FLV、房間狀態與即時聊天；不讀取或儲存 OKX 登入 cookie。
- 這些是平台前端使用、但未承諾穩定性的接口，平台改版、地區限制、限流或 WAF 都可能令插件需要更新。
- 四個插件只讀取直播內容，不執行下單、轉帳、發言或任何帳戶操作。
- Binance、OKX、YouTube、Twitch 及其標誌是各自權利人的商標；本專案是非官方社群整合。

參考：

- [AngelLive 原始碼](https://github.com/pcccccc/AngelLive)
- [AngelLive Plugin Builder](https://plugins.carsonn.works/)
- [OKX Orbit FAQ](https://www.okx.com/en-gb/help/okx-orbit-faq)
