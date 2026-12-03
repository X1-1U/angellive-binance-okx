import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function fixture(name) {
  return JSON.parse(await fs.readFile(path.join(root, "fixtures", name), "utf8"));
}

async function loadPlugin(pluginId, responder) {
  const requests = [];
  const Host = {
    raise(code, message, context) {
      const error = new Error(message);
      error.code = code;
      error.context = context;
      throw error;
    },
    makeError(code, message, context) {
      const error = new Error(message);
      error.code = code;
      error.context = context;
      return error;
    },
    http: {
      async request(input) {
        requests.push(input);
        const body = await responder(input);
        if (body && body.__raw !== undefined) {
          return { status: 200, headers: body.__headers, url: input.request.url, bodyText: body.__raw, bodyBase64: null };
        }
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          url: input.request.url,
          bodyText: JSON.stringify(body),
          bodyBase64: null
        };
      }
    }
  };
  const context = vm.createContext({
    Host,
    console,
    JSON,
    Math,
    Number,
    Object,
    String,
    Array,
    Date,
    Error,
    Promise,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout,
    clearTimeout
  });
  context.globalThis = context;
  const source = await fs.readFile(path.join(root, "plugins", pluginId, "index.js"), "utf8");
  new vm.Script(source, { filename: `${pluginId}/index.js` }).runInContext(context);
  return { plugin: context.LiveParsePlugin, requests, context };
}

function assertRoom(room, expectedType) {
  for (const key of [
    "userName",
    "roomTitle",
    "roomCover",
    "userHeadImg",
    "liveState",
    "userId",
    "roomId",
    "liveWatchedCount"
  ]) assert.equal(typeof room[key], "string", `${expectedType}.${key}`);
  assert.equal(room.liveType, expectedType);
}

const binanceList = await fixture("binance-live-list.json");
const binanceDetail = await fixture("binance-room-detail.json");
const binanceMP4Detail = await fixture("binance-room-detail-mp4.json");
const binanceLiveItem = binanceList.data.vos[0];
const binanceLiveDetail = {
  code: "000000",
  message: "ok",
  success: true,
  data: binanceLiveItem
};
const binanceChat = await fixture("binance-chat.json");
const nextBinanceChat = { code: "000000", success: true, data: { liveRoomChatMessage: [
  { seqId: 103, content: "第三條測試彈幕", displayName: "觀眾丙" },
  { seqId: 104, content: "第四條測試彈幕", displayName: "觀眾丁" }
] } };
const largeSequenceChat = { code: "000000", success: true, data: { liveRoomChatMessage: [
  { seqId: "90071992547409921", content: "大序號一", displayName: "甲" },
  { seqId: "90071992547409922", content: "大序號二", displayName: "乙" }
] } };
let binanceChatCalls = 0;
const binance = await loadPlugin("binance", async (input) => {
  const url = input.request.url;
  if (url.includes("feed/live/list")) {
    const body = JSON.parse(input.request.body);
    return body.pageIndex === 1
      ? binanceList
      : { code: "000000", success: true, data: { vos: [] } };
  }
  if (url.includes("feed-recommend/list")) return binanceList;
  if (url.includes("audio-live-recommend/list")) {
    return { code: "000000", success: true, data: { spaceLiveList: [] } };
  }
  if (url.includes("get-live-room-chat-message")) {
    binanceChatCalls += 1;
    if (binanceChatCalls === 1) return binanceChat;
    if (binanceChatCalls <= 3) return nextBinanceChat;
    return largeSequenceChat;
  }
  if (url.includes("room-detail")) {
    if (url.includes("44853539475241")) return binanceMP4Detail;
    if (url.includes("49990000123456")) return binanceLiveDetail;
    return binanceDetail;
  }
  throw new Error(`Unexpected Binance URL: ${url}`);
});
assert.equal(binance.plugin.apiVersion, 1);
assert.equal((await binance.plugin.getCategories({}))[0].subList[0].id, "all");
const binanceRooms = await binance.plugin.getRooms({ id: "all", page: 1 });
assert.equal(binanceRooms.length, 1);
assertRoom(binanceRooms[0], "binance");
assert.equal((await binance.plugin.getRooms({ id: "all", page: 2 })).length, 0);
const binanceResolved = await binance.plugin.resolveShare({
  shareCode: "https://www.binance.com/en/square/audio/replay?id=39715484101961"
});
assertRoom(binanceResolved, "binance");
assert.equal(binanceResolved.liveState, "2");
const binancePlayback = await binance.plugin.getPlayback({ roomId: "39715484101961" });
assert.equal(binancePlayback[0].qualitys[0].liveCodeType, "m3u8");
assert.equal(binancePlayback[0].qualitys[0].playbackHints.streamFormat, "hlsVod");
assert.equal(binancePlayback[0].qualitys[0].playbackHints.latencyMode, "standard");
assert.deepEqual(Array.from(binancePlayback[0].qualitys[0].playbackHints.preferredEngines), ["mePlayer"]);
const binanceMP4Playback = await binance.plugin.getPlayback({ roomId: "44853539475241" });
assert.equal(binanceMP4Playback[0].qualitys[0].title, "MP4 回放");
assert.equal(binanceMP4Playback[0].qualitys[0].liveCodeType, "m3u8");
assert.equal(binanceMP4Playback[0].qualitys[0].url.endsWith(".mp4"), true);
assert.equal(binanceMP4Playback[0].qualitys[0].playbackHints.streamFormat, "hlsVod");
assert.equal(binanceMP4Playback[0].qualitys[0].playbackHints.isLive, false);
const binanceFavoriteRoom = await binance.plugin.getRoomDetail({
  roomId: "39715484101961",
  userId: "fixture-square-uid"
});
assert.equal(binanceFavoriteRoom.roomId, "49990000123456");
assert.equal(binanceFavoriteRoom.liveState, "1");
assert.equal(
  (await binance.plugin.getLiveState({
    roomId: "39715484101961",
    userId: "fixture-square-uid"
  })).liveState,
  "1"
);
const binanceFavoritePlayback = await binance.plugin.getPlayback({
  roomId: "39715484101961",
  userId: "fixture-square-uid"
});
assert.equal(binanceFavoritePlayback[0].qualitys[0].roomId, "49990000123456");
assert.equal(binanceFavoritePlayback[0].qualitys[0].playbackHints.isLive, true);
assert.equal(binanceFavoritePlayback[0].qualitys[0].liveCodeType, "flv", "live playback defaults to FLV");
const binanceLiveQualities = binanceFavoritePlayback.flatMap((line) => Array.from(line.qualitys));
assert.ok(binanceLiveQualities.some((quality) => quality.liveCodeType === "m3u8"));
assert.ok(binanceLiveQualities.some((quality) => quality.liveCodeType === "flv"));
for (const quality of binanceLiveQualities) {
  assert.deepEqual(Array.from(quality.playbackHints.preferredEngines),
    quality.liveCodeType === "flv" ? ["mePlayer"] : ["avPlayer", "mePlayer"]);
  assert.equal(quality.playbackHints.latencyMode, "standard");
  assert.equal(quality.playbackHints.isLive, true);
}
const binanceFavoriteDanmaku = await binance.plugin.getDanmaku({
  roomId: "39715484101961",
  userId: "fixture-square-uid"
});
assert.equal(binanceFavoriteDanmaku.args.roomId, "49990000123456");
assert.equal((await binance.plugin.getLiveState({ roomId: "39715484101961" })).liveState, "2");
assert.equal(binance.requests[0].platformId, "binance");
assert.equal(binance.requests[0].authMode, "none");
assert.equal(binance.requests[0].request.headers.clienttype, "web");
assert.equal(binance.requests[0].request.headers.versioncode, "web");
assert.deepEqual(JSON.parse(binance.requests[0].request.body), { pageIndex: 1, pageSize: 20 });
assert.equal(binance.requests.some((item) => item.request.url.includes("feed-recommend/list")), true);
const binanceDanmaku = await binance.plugin.getDanmaku({ roomId: "49990000123456" });
assert.equal(binanceDanmaku.transport.kind, "websocket");
assert.equal(binanceDanmaku.transport.url, "wss://stream.binance.com:443/ws");
assert.equal(binanceDanmaku.transport.frameType, "text");
assert.equal(binanceDanmaku.runtime.driver, "plugin_js_v1");
assert.equal(binanceDanmaku.runtime.webSocketHeaderMode, "minimal_no_cookie");
const danmakuSession = await binance.plugin.createDanmakuSession({
  connectionId: "fixture-connection",
  roomId: "49990000123456",
  args: binanceDanmaku.args
});
assert.equal(danmakuSession.timer, undefined);
assert.equal(danmakuSession.messages.length, 2);
const binanceOpen = await binance.plugin.onDanmakuOpen({
  connectionId: "fixture-connection"
});
assert.equal(binanceOpen.timer.mode, "heartbeat");
assert.equal(binanceOpen.timer.intervalMs, 3000);
const ignoredBinanceFrame = await binance.plugin.onDanmakuFrame({
  connectionId: "fixture-connection",
  frameType: "text",
  text: JSON.stringify({ result: null, id: 1 })
});
assert.equal(ignoredBinanceFrame.messages.length, 0);
assert.equal(ignoredBinanceFrame.timer.mode, "heartbeat");
const firstBinanceTick = await binance.plugin.onDanmakuTick({ connectionId: "fixture-connection" });
assert.equal(firstBinanceTick.messages.length, 2);
assert.equal(firstBinanceTick.messages[0].nickname, "觀眾丙");
assert.equal(firstBinanceTick.timer.mode, "heartbeat");
assert.equal(firstBinanceTick.timer.intervalMs, 3000);
const duplicateBinanceTick = await binance.plugin.onDanmakuTick({ connectionId: "fixture-connection" });
assert.equal(duplicateBinanceTick.messages.length, 0);
const largeSequenceTick = await binance.plugin.onDanmakuTick({ connectionId: "fixture-connection" });
assert.equal(largeSequenceTick.messages.length, 2);
assert.equal(
  binance.requests.some((item) => item.request.url.includes("get-live-room-chat-message") && item.request.url.includes("&_=")),
  true
);
assert.equal((await binance.plugin.destroyDanmakuSession({ connectionId: "fixture-connection" })).ok, true);

// 聊天失敗不拋錯並退避；無 seqId 訊息不重播；優先原文；code "0" 視為成功。
const resilientChat = [
  new Error("network down"),
  { code: "0", success: true, data: { liveRoomChatMessage: [
    { squareUid: "u1", content: "原文留言", translatedContent: "translated", displayName: "甲" },
    { squareUid: "u2", content: "第二條", displayName: "乙" }
  ] } },
  new Error("rate limited"),
  { code: "000000", success: true, data: { liveRoomChatMessage: [
    { squareUid: "u0", content: "更早的新留言", displayName: "丙" },
    { squareUid: "u1", content: "原文留言", translatedContent: "translated", displayName: "甲" },
    { squareUid: "u2", content: "第二條", displayName: "乙" }
  ] } }
];
const resilientRequests = [];
const resilient = await loadPlugin("binance", async (input) => {
  const url = input.request.url;
  resilientRequests.push(url);
  if (url.includes("get-live-room-chat-message")) {
    const next = resilientChat.shift();
    if (next instanceof Error) throw next;
    return next;
  }
  if (url.includes("room-detail")) return binanceLiveDetail;
  throw new Error(`Unexpected Binance URL: ${url}`);
});
const resilientSession = await resilient.plugin.createDanmakuSession({
  connectionId: "resilient",
  roomId: "49990000123456"
});
assert.equal(resilientSession.ok, true);
assert.equal(resilientSession.messages.length, 0);
assert.equal((await resilient.plugin.onDanmakuOpen({ connectionId: "resilient" })).timer.intervalMs, 6000);
const resilientFirst = await resilient.plugin.onDanmakuTick({ connectionId: "resilient" });
assert.deepEqual(Array.from(resilientFirst.messages, (item) => item.text), ["原文留言", "第二條"]);
assert.equal(resilientFirst.timer.intervalMs, 3000);
const resilientFailed = await resilient.plugin.onDanmakuTick({ connectionId: "resilient" });
assert.equal(resilientFailed.messages.length, 0);
assert.equal(resilientFailed.timer.intervalMs, 6000);
const resilientShifted = await resilient.plugin.onDanmakuTick({ connectionId: "resilient" });
assert.deepEqual(Array.from(resilientShifted.messages, (item) => item.text), ["更早的新留言"]);

// 收藏的原房間正在直播時，不應觸發目錄掃描。
resilientRequests.length = 0;
assert.equal((await resilient.plugin.getLiveState({
  roomId: "49990000123456",
  userId: "fixture-square-uid"
})).liveState, "1");
assert.equal(resilientRequests.some((url) => url.includes("feed")), false);

// 分享連結只接受真正的 binance.com 網域。
await assert.rejects(
  resilient.plugin.resolveShare({ shareCode: "https://evil.example/?next=binance.com" }),
  (error) => error.code === "PARSE"
);
await assert.rejects(
  resilient.plugin.resolveShare({ shareCode: "https://binance.com@evil.example/live" }),
  (error) => error.code === "PARSE"
);
assert.equal(resilientRequests.some((url) => url.includes("evil.example")), false);

const okxList = await fixture("okx-live-list.json");
const okxToken = await fixture("okx-anonymous-token.json");
const okxStatus = await fixture("okx-live-status.json");
const okxPlaybackInfo = await fixture("okx-playback-info.json");
// OKX 2026-10 起把 /livestream/v1/info 回應加密：金鑰由 x-response-authorization 的 SHA-256 依 x-response-time 挑字元，AES-256-CBC、IV 全 0。
function okxEncrypted(value) {
  const authorization = crypto.randomBytes(16).toString("hex");
  const millis = 1792072371141;
  const seconds = Math.floor(millis / 1000);
  const digest = crypto.createHash("sha256").update(authorization).digest("hex");
  const start = Math.floor((seconds / 600) % 32), step = Math.floor((seconds / 3600) % 32);
  const chars = new Array(32);
  for (let c = 0; c < 32; c += 1) chars[31 - c] = digest[(start + (step + c) * c) % 32];
  const cipher = crypto.createCipheriv("aes-256-cbc", Buffer.from(chars.join(""), "utf8"), Buffer.alloc(16));
  const raw = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]).toString("base64");
  return { __raw: raw, __headers: { "Content-Type": "application/json", "X-Response-Authorization": authorization, "X-Response-Time": String(millis) } };
}
const okxNewest = await fixture("okx-danmaku-newest.json");
const okxHistory = await fixture("okx-danmaku-history.json");
const okxPush = await fixture("okx-danmaku-push.json");
const okx = await loadPlugin("okx", async (input) => {
  const url = input.request.url;
  if (url.includes("users-all")) return okxList;
  if (url.includes("anonymous-token")) return okxToken;
  if (url.includes("/status?shareCode=oldFixtureShare-1")) return {code:"0", data:{status:3}};
  if (url.includes("/status?")) return okxStatus;
  if (url.includes("/livestream/v1/info?")) return okxEncrypted(okxPlaybackInfo);
  throw new Error(`Unexpected OKX URL: ${url}`);
});
assert.equal(okx.plugin.apiVersion, 1);
assert.equal((await okx.plugin.getCategories({}))[0].subList[0].id, "all");
const okxRooms = await okx.plugin.getRooms({ id: "all", page: 1 });
assert.equal(okxRooms.length, 1);
assertRoom(okxRooms[0], "okx");
const okxFavoriteRoom = await okx.plugin.getRoomDetail({
  roomId: "oldFixtureShare-1",
  userId: "872836765600919552"
});
assert.equal(okxFavoriteRoom.roomId, "fixtureShareCode-1");
assert.equal(okxFavoriteRoom.liveState, "1");
assert.equal(
  (await okx.plugin.getLiveState({
    roomId: "oldFixtureShare-1",
    userId: "872836765600919552"
  })).liveState,
  "1"
);
const okxFavoritePlayback = await okx.plugin.getPlayback({
  roomId: "oldFixtureShare-1",
  userId: "872836765600919552"
});
assert.equal(okxFavoritePlayback[0].qualitys[0].roomId, "fixtureShareCode-1");
const okxFavoriteDanmaku = await okx.plugin.getDanmaku({
  roomId: "oldFixtureShare-1",
  userId: "872836765600919552"
});
assert.equal(okxFavoriteDanmaku.args.roomId, "fixtureShareCode-1");
const okxSearch = await okx.plugin.search({ keyword: "測試主播", page: 1 });
assert.equal(okxSearch[0].roomId, "fixtureShareCode-1");
const okxResolved = await okx.plugin.resolveShare({
  shareCode: "https://www.okx.com/livestream/stream-room?shareCode=fixtureShareCode-1"
});
assertRoom(okxResolved, "okx");
assert.equal((await okx.plugin.getLiveState({ roomId: "fixtureShareCode-1" })).liveState, "1");
const okxPlayback = await okx.plugin.getPlayback({ roomId: "fixtureShareCode-1" });
assert.equal(okxPlayback.length, 2);
assert.equal(okxPlayback[0].qualitys[0].liveCodeType, "m3u8");
assert.equal(okxPlayback[0].qualitys.some((item) => item.liveCodeType === "flv"), true);
// 2026-12 實測上游「HLS 自動」（abr.m3u8）全部 404：不可排第一（宿主預設選第一條），排在固定畫質之後。
assert.deepEqual(Array.from(okxPlayback[0].qualitys, (item) => item.title), ["HLS 高清", "FLV 高清", "HLS 自動"]);
assert.deepEqual(Array.from(okxPlayback[1].qualitys, (item) => item.title), ["HLS 自動"], "只有自動時仍保留");
for (const line of okxPlayback) {
  for (const quality of line.qualitys) {
    assert.equal(quality.playbackHints.latencyMode, "standard");
    assert.deepEqual(Array.from(quality.playbackHints.preferredEngines),
      quality.liveCodeType === "flv" ? ["mePlayer"] : ["avPlayer", "mePlayer"]);
    assert.equal(quality.playbackHints.isLive, true);
  }
}
const okxInfoRequest = okx.requests.find((item) => item.request.url.includes("/livestream/v1/info?"));
assert.equal(okxInfoRequest.request.headers.Platform, "web");
assert.equal(okxInfoRequest.request.headers["im-token"], "fixture-im-token");
const okxDanmaku = await okx.plugin.getDanmaku({ roomId: "fixtureShareCode-1" });
assert.equal(okxDanmaku.transport.kind, "websocket");
assert.equal(okxDanmaku.transport.frameType, "text");
assert.equal(okxDanmaku.headers["im-token"], "fixture-im-token");
const okxDanmakuSession = await okx.plugin.createDanmakuSession({
  connectionId: "okx-fixture-connection",
  roomId: "fixtureShareCode-1",
  args: okxDanmaku.args,
  headers: okxDanmaku.headers
});
assert.equal(okxDanmakuSession.ok, true);
const okxOpen = await okx.plugin.onDanmakuOpen({ connectionId: "okx-fixture-connection" });
assert.equal(
  Array.from(okxOpen.writes, (item) => JSON.parse(item.text).websocketCommand).join(","),
  "WSAuth"
);
const okxAuthFrame = await okx.plugin.onDanmakuFrame({
  connectionId: "okx-fixture-connection",
  frameType: "text",
  text: JSON.stringify({ websocketCommand: "WSAuth", code: 0, data: {} })
});
assert.equal(
  Array.from(okxAuthFrame.writes, (item) => JSON.parse(item.text).websocketCommand).join(","),
  "WSSubscribeToLivestream,WSGetNewestSeq"
);
const newestFrame = await okx.plugin.onDanmakuFrame({
  connectionId: "okx-fixture-connection",
  frameType: "text",
  text: JSON.stringify(okxNewest)
});
assert.equal(JSON.parse(newestFrame.writes[0].text).websocketCommand, "WSGetMsgByPage");
const historyFrame = await okx.plugin.onDanmakuFrame({
  connectionId: "okx-fixture-connection",
  frameType: "text",
  text: JSON.stringify(okxHistory)
});
assert.equal(historyFrame.messages.length, 2);
assert.equal(historyFrame.messages[0].nickname, "OKX 觀眾甲");
const pushFrame = await okx.plugin.onDanmakuFrame({
  connectionId: "okx-fixture-connection",
  frameType: "text",
  text: JSON.stringify(okxPush)
});
assert.equal(pushFrame.messages.length, 1);

const okxEndedStatus = {
  code: "0",
  msg: "",
  data: {
    status: 3,
    allowRecording: 1,
    channelId: "fixture-ended-channel"
  }
};
const okxEnded = await loadPlugin("okx", async (input) => {
  const url = input.request.url;
  if (url.includes("users-all")) return okxList;
  if (url.includes("anonymous-token")) return okxToken;
  if (url.includes("/status?")) return okxEndedStatus;
  throw new Error(`Unexpected ended OKX URL: ${url}`);
});
const okxStaleDirectoryRooms = await okxEnded.plugin.getRooms({ id: "all", page: 1 });
assert.equal(okxStaleDirectoryRooms[0].liveState, "1");
assert.equal(
  (await okxEnded.plugin.getLiveState({ roomId: "fixtureShareCode-1" })).liveState,
  "2"
);
assert.equal(
  (await okxEnded.plugin.getRoomDetail({ roomId: "fixtureShareCode-1" })).liveState,
  "2"
);
await assert.rejects(
  () => okxEnded.plugin.getPlayback({ roomId: "fixtureShareCode-1" }),
  (error) => error && error.code === "NOT_FOUND"
);
assert.equal(pushFrame.messages[0].text, "即時訊息");
assert.equal(pushFrame.timer.mode, "heartbeat");
assert.equal(pushFrame.timer.intervalMs, 5000);
const singlePushFrame = await okx.plugin.onDanmakuFrame({
  connectionId: "okx-fixture-connection",
  frameType: "text",
  text: JSON.stringify({ websocketCommand: "WSPushMsg", code: 0, data: {
    channelId: "fixture-channel-1",
    seq: "90071992547409923",
    textMessage: { text: "單條即時訊息" },
    senderName: { nickname: "OKX 觀眾丁" }
  } })
});
assert.equal(singlePushFrame.messages[0].text, "單條即時訊息");
const newestAfterMiss = await okx.plugin.onDanmakuFrame({
  connectionId: "okx-fixture-connection",
  frameType: "text",
  text: JSON.stringify({ websocketCommand: "WSGetNewestSeq", code: 0, data: {
    seqDtoList: [{ channelId: "fixture-channel-1", seq: "90071992547409924" }]
  } })
});
assert.equal(JSON.parse(newestAfterMiss.writes[0].text).websocketCommand, "WSGetMsgByPage");
const duplicatePush = await okx.plugin.onDanmakuFrame({
  connectionId: "okx-fixture-connection",
  frameType: "text",
  text: JSON.stringify(okxPush)
});
assert.equal(duplicatePush.messages.length, 0);
assert.equal(
  (await okx.plugin.onDanmakuTick({ connectionId: "okx-fixture-connection" })).writes[0].text,
  "ping"
);
assert.equal(
  (await okx.plugin.destroyDanmakuSession({ connectionId: "okx-fixture-connection" })).ok,
  true
);
assert.equal(okx.requests[0].platformId, "okx");
assert.equal(okx.requests[0].authMode, "none");

// Discovery must reach later primary pages, rank actual audience and share concurrent scans.
const hotBinance = await loadPlugin("binance", async (input) => {
  if (!input.request.url.includes("/feed/live/list")) return { code: "000000", data: { vos: [] } };
  const page = JSON.parse(input.request.body).pageIndex;
  const items = page <= 10 ? [{ ...binanceLiveItem, id: String(90000 + page),
    onlineCount: page === 1 ? 0 : undefined, viewerCount: page === 10 ? "1,234" : page,
    viewCount: 999999 }] : [];
  return { code: "000000", data: { vos: items } };
});
const hotBN = await Promise.all([hotBinance.plugin.getRooms({ page: 1 }), hotBinance.plugin.getRooms({ page: 1 })]);
assert.equal(hotBN[0].length, 10);
assert.equal(hotBN[0][0].roomId, "90010");
assert.equal(hotBN[0][0].liveWatchedCount, "1234");
assert.equal(hotBN[0].at(-1).liveWatchedCount, "0");
assert.equal(hotBinance.requests.filter(r => r.request.url.includes("/feed/live/list")).length, 12);
for (const request of hotBinance.requests) {
  assert.equal(request.request.headers.lang, "zh-TW");
  assert.equal(request.request.headers["Accept-Language"], "zh-TW,zh-CN;q=0.9,zh;q=0.8");
}

let activeDirectoryRequests = 0;
let maxDirectoryRequests = 0;
const hotOKX = await loadPlugin("okx", async (input) => {
  const url = new URL(input.request.url);
  assert.ok(url.pathname.endsWith("users-all"));
  activeDirectoryRequests += 1;
  maxDirectoryRequests = Math.max(maxDirectoryRequests, activeDirectoryRequests);
  await new Promise(resolve => setTimeout(resolve, 1));
  activeDirectoryRequests -= 1;
  const late = url.searchParams.get("pageSize") === "20" && url.searchParams.get("pageIndex") === "1";
  const user = { ...okxList.data.users[0], livestream: {
    ...okxList.data.users[0].livestream,
    shareCode: late ? "hot-second-page" : "cold-first-page", viewerCount: late ? "2,345" : 0
  }, viewerCount: 99999 };
  return { code: "0", data: { total: 40, users: [user] } };
});
const hotOK = await Promise.all([hotOKX.plugin.getRooms({ page: 1 }), hotOKX.plugin.getRooms({ page: 1 })]);
assert.equal(hotOK[0].length, 2);
assert.equal(hotOK[0][0].roomId, "hot-second-page");
assert.equal(hotOK[0][0].liveWatchedCount, "2345");
assert.equal(hotOK[0][1].liveWatchedCount, "0");
assert.ok(maxDirectoryRequests <= 4);
assert.equal(hotOKX.requests.filter(r => r.request.url.endsWith("pageIndex=0&pageSize=20")).length, 1);
assert.ok(hotOKX.requests.every(r => r.request.headers["Accept-Language"] === "zh-TW,zh-CN;q=0.9,zh;q=0.8"));
// A cached live room is only identity/artwork. Refresh failures must clear its live badge,
// while successful offline and subsequent live responses must remain authoritative.
for (const id of ["binance", "okx"]) {
  let phase = "live";
  const instance = await loadPlugin(id, async (input) => {
    const url = input.request.url;
    if (phase === "failed") throw new Error("simulated unreachable upstream");
    if (id === "binance") {
      if (url.includes("room-detail") || url.includes("/pgc/content/")) {
        const data = {...binanceLiveItem};
        if (phase === "ended") {data.liveStatus = 3; data.streamStatus = 0;}
        if (phase === "missing") {delete data.liveStatus; delete data.status; delete data.streamStatus;}
        return {code:"000000", success:true, data};
      }
      if (url.includes("feed/live/list")) return JSON.parse(input.request.body).pageIndex === 1 ? binanceList : {code:"000000",success:true,data:{vos:[]}};
      if (url.includes("feed-recommend/list")) return binanceList;
      if (url.includes("audio-live-recommend/list")) return {code:"000000",success:true,data:{spaceLiveList:[]}};
    } else {
      if (url.includes("users-all")) return okxList;
      if (url.includes("anonymous-token")) return okxToken;
      if (url.includes("/status?")) return {code:"0",data:phase === "missing" ? {} : {...okxStatus.data,status:phase === "ended" ? 3 : 1,allowRecording:0}};
    }
    throw new Error("Unexpected refresh request");
  });
  const room = (await instance.plugin.getRooms({page:1}))[0];
  const payload = {roomId:room.roomId};
  assert.equal((await instance.plugin.getRoomDetail(payload)).liveState, "1");
  phase = "failed";
  const unknown = await instance.plugin.getRoomDetail(payload);
  assert.equal(unknown.liveState, "3", `${id}: failed refresh must not reuse live state`);
  assert.equal(unknown.roomId, room.roomId);
  assert.equal(unknown.userName, room.userName, `${id}: preserve cached identity`);
  assert.equal((await instance.plugin.getLiveState(payload)).liveState, "3");
  phase = "missing";
  assert.equal((await instance.plugin.getRoomDetail(payload)).liveState, "3", `${id}: absent fresh status must not inherit cached live status`);
  phase = "ended";
  assert.equal((await instance.plugin.getRoomDetail(payload)).liveState, "0", `${id}: authoritative offline clears cached live state`);
  phase = "live";
  assert.equal((await instance.plugin.getRoomDetail(payload)).liveState, "1", `${id}: next successful refresh recovers live state`);

  // Advance a fake clock by each request's full timeout: no real sleeps required.
  let clock = 100000;
  const slow = await loadPlugin(id, async (input) => {
    assert.ok(input.request.timeout > 0 && input.request.timeout <= 8);
    clock += input.request.timeout * 1000;
    throw new Error("simulated full request timeout");
  });
  slow.context.Date = {now:()=>clock};
  const slowResult = await slow.plugin.getRoomDetail({roomId:room.roomId,userId:room.userId});
  assert.equal(slowResult.liveState, "3");
  assert.ok(clock <= 116000, `${id}: entire refresh must fit within its 16-second budget`);
  assert.ok(slow.requests.length <= 4);
}
// Four-second valid responses must not turn every favorite unknown after a slower route.
for (const id of ["binance", "okx"]) {
  let clock = 100000, mode = "live";
  const route = await loadPlugin(id, async(input) => {
    const url = input.request.url;
    const delay = mode === "directory-failed" && (url.includes("feed/live/list") || url.includes("users-all")) ? 10000 : 4000;
    clock += Math.min(delay, input.request.timeout * 1000);
    if (delay > input.request.timeout * 1000) throw new Error("simulated slow route timeout");
    if (id === "binance") return {code:"000000",success:true,data:{...binanceLiveItem,liveStatus:mode === "live" ? 1 : 3,streamStatus:mode === "live" ? 1 : 0}};
    if (url.includes("anonymous-token")) return okxToken;
    return {code:"0",data:{...okxStatus.data,status:mode === "live" ? 1 : 3,allowRecording:0}};
  });
  route.context.Date = {now:()=>clock};
  const payload = {roomId:id === "binance" ? "49990000123456" : "fixtureShareCode-1",userId:"route-user"};
  assert.equal((await route.plugin.getRoomDetail(payload)).liveState,"1", `${id}: 4-second valid status survives`);
  mode = "directory-failed"; clock = 200000;
  assert.equal((await route.plugin.getRoomDetail(payload)).liveState,"0", `${id}: optional directory failure must not erase freshly confirmed offline state`);
  assert.ok(clock <= 216000);
}
// Binance's endpoint may repeat the same nonempty replay page. Stop repeated slices.
// Concurrent favorites share directory discovery (and OKX anonymous auth), not their status.
for (const id of ["binance", "okx"]) {
  let auths = 0, directoryCalls = 0;
  const batch = await loadPlugin(id, async(input) => {
    const url = input.request.url;
    if (url.includes("anonymous-token")) {auths++; await Promise.resolve(); return okxToken;}
    if (url.includes("feed/live/list")) {
      directoryCalls++; await Promise.resolve();
      return {code:"000000",success:true,data:{vos:[{...binanceLiveItem,liveStatus:3}]}};
    }
    if (url.includes("users-all")) {directoryCalls++; await Promise.resolve(); return {code:"0",data:{total:0,users:[]}};}
    return id === "binance" ? {code:"000000",success:true,data:{...binanceLiveItem,liveStatus:3,streamStatus:0}} : {code:"0",data:{status:3,allowRecording:0}};
  });
  batch.context.Date = {now:()=>100000};
  const results = await Promise.all(["a","b","c"].map(userId=>batch.plugin.getRoomDetail({roomId:id === "binance" ? "49990000123456" : "fixtureShareCode-1",userId})));
  assert.ok(results.every(room=>room.liveState === "0"));
  // Binance fetches one parallel batch of 4 pages; the three favorites still share it.
  assert.equal(directoryCalls,id === "binance" ? 4 : 1);
  if (id === "okx") assert.equal(auths,1);
}
// The three other IDs use the same host freshness contract, including the translating test ID.
// A cold favorite refresh must find a new session without a prior directory load.
for (const id of ["binance", "okx"]) {
  const cold = await loadPlugin(id, async (input) => {
    const url = input.request.url;
    if (id === "binance") {
      if (url.includes("room-detail")) return url.includes("39715484101961") ? binanceDetail : binanceLiveDetail;
      if (url.includes("feed/live/list")) return binanceList;
    } else {
      if (url.includes("anonymous-token")) return okxToken;
      if (url.includes("/status?")) return url.includes("oldFixtureShare-1") ? {code:"0",data:{status:3}} : okxStatus;
      if (url.includes("users-all")) return okxList;
    }
    throw new Error("Unexpected cold favorite request");
  });
  const room = await cold.plugin.getRoomDetail({roomId:id === "binance" ? "39715484101961" : "oldFixtureShare-1",userId:id === "binance" ? "fixture-square-uid" : "872836765600919552"});
  assert.equal(room.liveState, "1");
  assert.equal(room.roomId, id === "binance" ? "49990000123456" : "fixtureShareCode-1");
}
// A live session missing from the directory must still be found through the host's profile.
{
  let profileCalls = 0;
  const hidden = await loadPlugin("binance", async (input) => {
    const url = input.request.url;
    if (url.includes("pgc/user/client")) {
      profileCalls++;
      assert.equal(JSON.parse(input.request.body).squareUid, "hidden-host-uid");
      return {code:"000000",success:true,data:{squareUid:"hidden-host-uid",liveStatusVO:{isLive:false,contentId:49990000999999}}};
    }
    if (url.includes("room-detail")) {
      if (url.includes("49990000999999")) return {code:"000000",success:true,data:{...binanceLiveItem,contentId:"49990000999999",liveStatus:1,status:2,streamStatus:0}};
      return binanceDetail;
    }
    if (url.includes("feed/live/list")) return {code:"000000",success:true,data:{vos:[]}};
    if (url.includes("pgc/feed") || url.includes("audio-live-recommend")) return {code:"000000",success:true,data:{}};
    throw new Error("Unexpected hidden-session request " + url);
  });
  const payload = {roomId:"39715484101961",userId:"hidden-host-uid"};
  const room = await hidden.plugin.getRoomDetail(payload);
  assert.equal(room.liveState, "1", "profile-listed session overrides the old replay");
  assert.equal(room.roomId, "49990000999999");
  const playback = await hidden.plugin.getPlayback(payload);
  assert.equal(playback[0].qualitys[0].roomId, "49990000999999");
  assert.equal(playback[0].qualitys[0].playbackHints.isLive, true);
  assert.ok(profileCalls >= 2);
}
for (const id of ["twitch-live", "twitch-live-test", "youtube-tw"]) {
  let phase = "live", translations = 0;
  const instance = await loadPlugin(id, async (input) => {
    if (input.request.url.includes("/translate")) {translations++; throw new Error("translation must not block refresh");}
    assert.equal(input.request.timeout, 5);
    if (phase === "failed") throw new Error("simulated refresh failure");
    if (id === "youtube-tw") return {playabilityStatus:{status:"OK"},videoDetails:{videoId:"testvideo01",channelId:"UCprobe",author:"probe",title:"Uncached English room title today",isLive:true},microformat:{playerMicroformatRenderer:{liveBroadcastDetails:{isLiveNow:phase !== "ended"}}}};
    return {data:{user:{id:"probe-id",login:"probe",displayName:"probe",lastBroadcast:{title:"Uncached English room title today"},stream:phase === "ended" ? null : {title:"Uncached English room title today",viewersCount:1}}}};
  });
  const payload = {roomId:id === "youtube-tw" ? "testvideo01" : "probe"};
  const live = await instance.plugin.getRoomDetail(payload);
  assert.equal(live.liveState, "1");
  phase = "failed";
  const unknown = await instance.plugin.getRoomDetail(payload);
  assert.equal(unknown.liveState, "3");
  assert.equal(unknown.userName, live.userName);
  assert.equal(await instance.plugin.getLiveState(payload), "3");
  phase = "ended";
  assert.equal((await instance.plugin.getRoomDetail(payload)).liveState, "0");
  phase = "live";
  assert.equal((await instance.plugin.getRoomDetail(payload)).liveState, "1");
  assert.equal(translations, 0, `${id}: status refresh must not wait on translation`);
}
console.log("contract: OK (binance, okx, refresh freshness, timeout budget, recovery, popularity, pagination, concurrency)");
