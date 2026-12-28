/**
 * dsh-perf-guard — Browser half (self-contained client bundle, v0.3.0).
 *
 * ZERO background polling, ZERO rAF loops, ZERO unsolicited network beacons.
 * Provides:
 *   1. Pure CSS offscreen rendering optimization (`content-visibility: auto`) + optional Hang Mode;
 *   2. Configurable SessionEventStream slimming (auto-yields if `dsh-lag-guard` is already active);
 *   3. "Performance Cockpit" settings section ("性能护航") with SVG health gauge, 2x2 preset cards,
 *      3 segmented tabs, visual storage bars, before/after delta snapshots, and reversible cold archiver.
 */
try {
window.__ModuleLoader__.load({
  id: "@dyapple/dsh-light-guard",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    var React = require("react");
    var h = React.createElement;

    var PLUGIN_NAME = "dsh-light-guard";
    var PACKAGE_NAME = "@dyapple/dsh-light-guard";
    var VERSION = "0.1.0-alpha.3";
    var API_PREFIX = "dsh-light-guard";
    var LOCAL_CACHE_KEY = "dsh.lightGuard.config.v1";
    var SOFT_RELOAD_KEY = "dsh.lightGuard.softReload.v1";
    var STYLE_ELEMENT_ID = "dsh-light-guard-style";
    var PATCHED_SELF = Symbol.for("dsh-light-guard.stream-patched.v1");
    var PATCHED_LAG_GUARD = Symbol.for("dsh-lag-guard.patched.v1");

    function readRendererMemoryNow() {
      var domNodes = typeof document !== "undefined" ? document.querySelectorAll("*").length : 0;
      var m = typeof performance !== "undefined" && performance.memory ? performance.memory : null;
      return {
        domNodes: domNodes,
        jsHeapUsedMB: m ? Math.round((m.usedJSHeapSize / 1048576) * 10) / 10 : null,
        jsHeapTotalMB: m ? Math.round((m.totalJSHeapSize / 1048576) * 10) / 10 : null,
        jsHeapLimitMB: m ? Math.round((m.jsHeapSizeLimit / 1048576) * 10) / 10 : null
      };
    }

    function readSoftReloadState() {
      try {
        if (typeof localStorage !== "undefined") {
          var raw = localStorage.getItem(SOFT_RELOAD_KEY);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") return parsed;
          }
        }
      } catch {}
      return { status: "untested" };
    }

    function writeSoftReloadState(st) {
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(SOFT_RELOAD_KEY, JSON.stringify(st));
        }
      } catch {}
    }

    // Circuit breaker: settle any pending soft-reload attempt on module boot
    (function settleSoftReloadOnBoot() {
      var st = readSoftReloadState();
      if (st && st.status === "pending" && typeof st.attemptAt === "number") {
        var elapsed = Date.now() - st.attemptAt;
        if (elapsed >= 0 && elapsed <= 20000) {
          // Wait briefly for initial render so afterDom/afterHeap reflect real post-reload state
          var finalize = function () {
            var after = readRendererMemoryNow();
            writeSoftReloadState(Object.assign({}, st, {
              status: "verified",
              afterHeapMB: after.jsHeapUsedMB,
              afterDom: after.domNodes,
              verifiedAt: Date.now()
            }));
          };
          if (typeof setTimeout === "function") setTimeout(finalize, 1200);
          else finalize();
        } else {
          writeSoftReloadState(Object.assign({}, st, {
            status: "failed",
            failedAt: Date.now()
          }));
        }
      }
    })();

    var DEFAULT_CFG = {
      preset: "heavy",
      cssOffscreenEnabled: true,
      chatWindowEnabled: true,
      chatWindowMarginPx: 1200,
      fastSessionReadEnabled: true,
      streamGuardEnabled: true,
      hangModeEnabled: false,
      sessionWarnEnabled: true,
      longUptimeWarnEnabled: true,
      maxMessages: 100,
      minMessages: 20,
      minTurns: 1,
      maxHeaderToolsChars: 120000,
      maxToolResultChars: 49152,
      maxToolCallArgsChars: 16384,
      sessionWarnMB: 5,
      archiveMinAgeDays: 30,
      archiveMinSizeMB: 0,
      expGpuLiteEnabled: false,
      expUltraLeanEnabled: false,
      expStreamCoalesceMs: 0,
      exemptSessions: [],
      snapshots: []
    };

    var runtimeConfig = loadCachedConfig();
    var streamState = {
      status: "idle", // "installed" | "yielded-to-lag-guard" | "unavailable" | "idle"
      opens: 0,
      records: 0,
      clampedRequests: 0,
      messagesSavedCap: 0,
      toolsCharsDropped: 0,
      resultsTrimmed: 0,
      argsTrimmed: 0,
      trimmedChars: 0,
      lastOpenMs: 0
    };
    var hostFeatureStats = {
      fastRead: {
        installed: false,
        enabled: true,
        legacyUnwrapped: false,
        calls: 0,
        liveHits: 0,
        fallbacks: 0,
        totalMs: 0,
        lastMs: 0
      }
    };
    var configChangeListeners = new Set();

    function notifyConfigChange() {
      configChangeListeners.forEach(function (fn) {
        try { fn(); } catch {}
      });
    }

    function updateHostStats(fastRead) {
      if (fastRead && typeof fastRead === "object") {
        hostFeatureStats.fastRead = Object.assign({}, hostFeatureStats.fastRead, fastRead);
      }
    }

    function loadCachedConfig() {
      try {
        if (typeof localStorage !== "undefined") {
          var raw = localStorage.getItem(LOCAL_CACHE_KEY);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
              return Object.assign({}, DEFAULT_CFG, parsed);
            }
          }
        }
      } catch {}
      return Object.assign({}, DEFAULT_CFG);
    }

    function saveCachedConfig(cfg) {
      // Preserve existing local fields when merging partial/older host payloads
      runtimeConfig = Object.assign({}, DEFAULT_CFG, runtimeConfig, cfg || {});
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(runtimeConfig));
        }
      } catch {}
      applyCssOptimization(runtimeConfig);
      syncChatWindowFeature();
      notifyConfigChange();
    }

    function apiUrl(subpath) {
      try {
        return new URL("api/" + API_PREFIX + "/" + subpath, document.baseURI).toString();
      } catch {
        return "/api/" + API_PREFIX + "/" + subpath;
      }
    }

    function apiGet(subpath) {
      return fetch(apiUrl(subpath), {
        method: "GET",
        headers: { "cache-control": "no-store" },
        credentials: "same-origin"
      }).then(function (r) {
        if (r.status === 404) return { ok: false, reason: "宿主接口未注册（404）：若刚安装/升级请重启一次 DSH；若重启后仍出现，请查看 DSH 宿主日志中的 [dsh-light-guard] 警告" };
        return r.json();
      });
    }

    function apiPost(subpath, body, method) {
      return fetch(apiUrl(subpath), {
        method: method || "POST",
        headers: { "content-type": "application/json", "cache-control": "no-store" },
        credentials: "same-origin",
        body: JSON.stringify(body || {})
      }).then(function (r) {
        if (r.status === 404) return { ok: false, reason: "宿主接口未注册（404）：若刚安装/升级请重启一次 DSH；若重启后仍出现，请查看 DSH 宿主日志中的 [dsh-light-guard] 警告" };
        return r.json();
      });
    }

    // ── 1) Pure CSS Offscreen Optimization, Hang Mode & Experimental GPU Lite ─
    var SIDEBAR_ROW_SELECTOR = "[role='treeitem'][class*='sessionRow']";
    var CHAT_TURN_SELECTOR = "[data-chat-turn]:not([hidden]), [data-testid*='turn'], [class*='turnContainer'], [class*='messageItem']";
    var STEP_PROCESS_SELECTOR = "[data-step-process]:not([hidden])";

    function probeCssOffscreenHits() {
      if (typeof document === "undefined") return { sidebar: 0, chat: 0, steps: 0, styleInjected: false };
      var sidebar = 0;
      var chat = 0;
      var steps = 0;
      try { sidebar = document.querySelectorAll(SIDEBAR_ROW_SELECTOR).length; } catch {}
      try { chat = document.querySelectorAll(CHAT_TURN_SELECTOR).length; } catch {}
      try { steps = document.querySelectorAll(STEP_PROCESS_SELECTOR).length; } catch {}
      var styleEl = document.getElementById(STYLE_ELEMENT_ID);
      return { sidebar: sidebar, chat: chat, steps: steps, styleInjected: !!(styleEl && styleEl.textContent) };
    }

    function applyCssOptimization(cfg) {
      if (typeof document === "undefined" || !document.head) return;
      var existing = document.getElementById(STYLE_ELEMENT_ID);
      if (!cfg.cssOffscreenEnabled && !cfg.hangModeEnabled && !cfg.expGpuLiteEnabled) {
        if (existing) existing.remove();
        return;
      }
      var rules = [];
      if (cfg.cssOffscreenEnabled) {
        rules.push(
          SIDEBAR_ROW_SELECTOR + " { content-visibility: auto; contain-intrinsic-size: auto 34px; }",
          CHAT_TURN_SELECTOR + " { content-visibility: auto; contain-intrinsic-size: auto 120px; }"
        );
        if (cfg.preset === "heavy" || cfg.expUltraLeanEnabled || (typeof cfg.maxMessages === "number" && cfg.maxMessages <= 120)) {
          rules.push(
            STEP_PROCESS_SELECTOR + " { content-visibility: auto; contain-intrinsic-size: auto 48px; }"
          );
        }
      }
      if (cfg.hangModeEnabled) {
        // Targeted selectors ONLY — never use `*, *::before, *::after` which quadruples Blink style matching cost!
        rules.push(
          "[class*='spinner'], [class*='Spinner'], [class*='pulse'], [class*='Pulse'], [class*='loading'], [class*='Loading'] { animation: none !important; }",
          "[role='main'], main { scroll-behavior: auto !important; }"
        );
      }
      if (cfg.expGpuLiteEnabled) {
        // Targeted code-block height cap only (no global wildcard rules)
        rules.push(
          "pre { max-height: 280px !important; overflow: auto !important; contain: content; }"
        );
      }
      var cssText = rules.join("\n");
      if (!existing) {
        existing = document.createElement("style");
        existing.id = STYLE_ELEMENT_ID;
        document.head.appendChild(existing);
      }
      if (existing.textContent !== cssText) {
        existing.textContent = cssText;
      }
    }

    // ── 2) Configurable Stream Slimming (coexists peacefully with dsh-lag-guard) ─
    function clampRequest(request) {
      if (!runtimeConfig.streamGuardEnabled && !runtimeConfig.expUltraLeanEnabled) return request;
      if (request === null || typeof request !== "object") return request;
      var baseMax = Math.max(10, Math.min(500, Math.floor(Number(runtimeConfig.maxMessages) || 120)));
      var max = runtimeConfig.expUltraLeanEnabled ? Math.min(baseMax, 40) : baseMax;
      var wanted = typeof request.maxMessages === "number" ? request.maxMessages : max;
      if (wanted > max) {
        streamState.clampedRequests++;
        streamState.messagesSavedCap += (wanted - max);
      }
      var next = Object.assign({}, request, { maxMessages: Math.min(wanted, max) });
      if (request.turnWindow && typeof request.turnWindow === "object") {
        var minMessages = Math.min(
          Math.max(0, Math.floor(Number(runtimeConfig.minMessages) || 20)),
          next.maxMessages
        );
        var minTurns = Math.max(1, Math.floor(Number(runtimeConfig.minTurns) || 1));
        next.turnWindow = Object.assign({}, request.turnWindow, { minMessages: minMessages, minTurns: minTurns });
      }
      return next;
    }

    function elideText(text, limit) {
      return text.slice(0, limit) + "\n… [dsh-light-guard] 已折叠 " + (text.length - limit) + " 字符（仅影响前端显示，原始日志与模型上下文未改动）";
    }

    function measureChars(val) {
      try {
        var s = JSON.stringify(val);
        return s ? s.length : 0;
      } catch {
        return 0;
      }
    }

    function slimEvent(entry) {
      if ((!runtimeConfig.streamGuardEnabled && !runtimeConfig.expUltraLeanEnabled) || !entry || typeof entry !== "object") return;
      var ev = entry.event || entry;
      if (!ev || typeof ev !== "object") return;

      var maxTools = Number(runtimeConfig.maxHeaderToolsChars) || 0;
      if (runtimeConfig.expUltraLeanEnabled) maxTools = maxTools > 0 ? Math.min(maxTools, 60000) : 60000;
      if (maxTools > 0 && ev.type === "request/header" && ev.header && Array.isArray(ev.header.tools) && ev.header.tools.length > 0) {
        var chars = measureChars(ev.header.tools);
        if (chars > maxTools) {
          ev.header.toolsDropped = ev.header.tools.length;
          ev.header.toolsChars = chars;
          ev.header.tools = [];
          streamState.toolsCharsDropped += chars;
        }
      }

      var maxRes = Number(runtimeConfig.maxToolResultChars) || 0;
      if (runtimeConfig.expUltraLeanEnabled) maxRes = maxRes > 0 ? Math.min(maxRes, 4096) : 4096;
      if (maxRes > 0 && typeof ev.type === "string" && ev.type.indexOf("tool") !== -1) {
        if (typeof ev.output === "string" && ev.output.length > maxRes) {
          streamState.trimmedChars += (ev.output.length - maxRes);
          ev.output = elideText(ev.output, maxRes);
          streamState.resultsTrimmed++;
        }
        if (typeof ev.content === "string" && ev.content.length > maxRes) {
          streamState.trimmedChars += (ev.content.length - maxRes);
          ev.content = elideText(ev.content, maxRes);
          streamState.resultsTrimmed++;
        }
      }

      var maxArgs = Number(runtimeConfig.maxToolCallArgsChars) || 0;
      if (maxArgs > 0 && typeof ev.arguments === "string" && ev.arguments.length > maxArgs) {
        streamState.trimmedChars += (ev.arguments.length - maxArgs);
        ev.arguments = elideText(ev.arguments, maxArgs);
        streamState.argsTrimmed++;
      }
    }

    function slimRecords(records) {
      if (!Array.isArray(records)) return;
      streamState.records += records.length;
      for (var i = 0; i < records.length; i++) {
        slimEvent(records[i]);
      }
    }

    var streamGuardOwned = null;

    function installStreamGuard() {
      var controller;
      try {
        controller = require("@deepseek-ai/dsh-api-session-controller");
      } catch {
        streamState.status = "unavailable";
        return false;
      }
      var Stream = controller && controller.SessionEventStream;
      if (typeof Stream !== "function" || !Stream.prototype) {
        streamState.status = "unavailable";
        return false;
      }
      var proto = Stream.prototype;
      if (proto[PATCHED_LAG_GUARD] === true) {
        streamState.status = "yielded-to-lag-guard";
        return false;
      }
      if (proto[PATCHED_SELF] === true) {
        streamState.status = "installed";
        return true;
      }

      var origFollow = proto.follow;
      var origReadPage = proto.readPage;

      if (typeof origFollow === "function") {
        proto.follow = function perfGuardFollow(request, signal) {
          var t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
          var source = origFollow.call(this, clampRequest(request), signal);
          return (async function* () {
            var lastEntryAt = 0;
            for await (var frame of source) {
              if (frame && typeof frame === "object") {
                if (frame.type === "opened" && frame.page && typeof frame.page === "object") {
                  slimRecords(frame.page.records);
                  streamState.opens++;
                  var t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
                  streamState.lastOpenMs = +(t1 - t0).toFixed(1);
                } else if (frame.type === "entry" && frame.entry !== undefined) {
                  slimRecords([frame.entry]);
                }
              }
              yield frame;
            }
          })();
        };
      }

      if (typeof origReadPage === "function") {
        proto.readPage = async function perfGuardReadPage(request, throughSeq, signal) {
          var page = await origReadPage.call(this, clampRequest(request), throughSeq, signal);
          if (page && typeof page === "object") slimRecords(page.records);
          return page;
        };
      }

      streamGuardOwned = {
        proto: proto,
        follow: proto.follow,
        readPage: proto.readPage,
        origFollow: origFollow,
        origReadPage: origReadPage
      };
      Object.defineProperty(proto, PATCHED_SELF, { value: true, enumerable: false, configurable: true });
      streamState.status = "installed";
      return true;
    }

    function uninstallStreamGuard() {
      var owned = streamGuardOwned;
      if (!owned) return;
      streamGuardOwned = null;
      try {
        if (owned.proto.follow === owned.follow && typeof owned.origFollow === "function") {
          owned.proto.follow = owned.origFollow;
        }
        if (owned.proto.readPage === owned.readPage && typeof owned.origReadPage === "function") {
          owned.proto.readPage = owned.origReadPage;
        }
        if (owned.proto[PATCHED_SELF] === true) delete owned.proto[PATCHED_SELF];
      } catch {}
      if (streamState.status === "installed") streamState.status = "idle";
    }

    // ── 2.2) Chat row offscreen window (merged from dsh-chat-window) ────────
    // The shipped ChatFlow keeps every loaded Chat node mounted: folding uses
    // `hidden="until-found"` rather than unmounting it, and scrolling older
    // history only grows the window. While a `.flowItem` row is far outside
    // the conversation scrollport its original renderer is unmounted and the
    // row keeps a placeholder of the last measured height; scrolling back
    // mounts it again. The slot entry's `component` is replaced in place so
    // the original entry's children table, locale face, inject face, store
    // seat and `renderSlot` stay intact. The original component is restored
    // when the feature is disabled or the plugin unloads.
    var CHAT_WINDOW_GATE_MARK = Symbol.for("dsh-light-guard.chat-window.gate.v1");
    var CHAT_WINDOW_ESTIMATES = {
      "user": 80,
      "assistant-step": 140,
      "tool-call": 120,
      "context": 80,
      "turn-process": 40,
      "turn-trigger": 64,
      "turn-tail": 40,
      "system-prompt": 40,
      "command": 48,
      "command-input": 48,
      "turn-error": 80,
      "compaction": 60,
      "manual-compaction": 60,
      "model-retry": 60,
      "inherited-history": 48,
      "question-reply": 72,
      "workflow-run": 120,
      "unknown": 60
    };
    var chatWindowObserverPools = new Map();
    var chatWindowSizeObserver = null;
    var chatWindowSizeTargets = new Map();
    var chatWindowState = {
      status: "idle", // "idle" | "installed" | "unavailable" | "disabled"
      entries: 0,
      wraps: 0,
      marginPx: 0
    };
    var chatWindowRuntime = {
      slots: null,
      started: false,
      touched: new Map(),
      timers: [],
      unsubscribe: null,
      marginPx: 0
    };
    var useChatLayoutEffect = typeof React.useLayoutEffect === "function" ? React.useLayoutEffect : React.useEffect;

    function chatWindowMargin() {
      var n = Math.floor(Number(runtimeConfig.chatWindowMarginPx) || 1200);
      return Math.max(200, Math.min(5000, n));
    }

    function observeChatVisibility(row, root, marginPx, callback) {
      if (typeof IntersectionObserver !== "function") {
        callback(true);
        return function () {};
      }
      var pool = chatWindowObserverPools.get(root);
      if (pool === undefined || pool.marginPx !== marginPx) {
        if (pool !== undefined) {
          try { pool.io.disconnect(); } catch {}
        }
        var targets = new Map();
        var io = new IntersectionObserver(function (entries) {
          for (var i = 0; i < entries.length; i++) {
            var entry = entries[i];
            var set = targets.get(entry.target);
            if (set === undefined) continue;
            set.forEach(function (cb) { cb(entry.isIntersecting); });
          }
        }, { root: root || null, rootMargin: marginPx + "px 0px", threshold: 0 });
        pool = { io: io, targets: targets, marginPx: marginPx };
        chatWindowObserverPools.set(root, pool);
      }
      var callbacks = pool.targets.get(row);
      if (callbacks === undefined) {
        callbacks = new Set();
        pool.targets.set(row, callbacks);
        pool.io.observe(row);
      }
      callbacks.add(callback);
      var poolRef = pool;
      return function () {
        callbacks.delete(callback);
        if (callbacks.size === 0) {
          poolRef.targets.delete(row);
          try { poolRef.io.unobserve(row); } catch {}
          if (poolRef.targets.size === 0) {
            try { poolRef.io.disconnect(); } catch {}
            if (chatWindowObserverPools.get(root) === poolRef) chatWindowObserverPools.delete(root);
          }
        }
      };
    }

    function observeChatRowSize(row, callback) {
      if (typeof ResizeObserver !== "function") return function () {};
      if (chatWindowSizeObserver === null) {
        chatWindowSizeObserver = new ResizeObserver(function (entries) {
          for (var i = 0; i < entries.length; i++) {
            var set = chatWindowSizeTargets.get(entries[i].target);
            if (set === undefined) continue;
            set.forEach(function (cb) { cb(); });
          }
        });
      }
      var set = chatWindowSizeTargets.get(row);
      if (set === undefined) {
        set = new Set();
        chatWindowSizeTargets.set(row, set);
        chatWindowSizeObserver.observe(row);
      }
      set.add(callback);
      return function () {
        set.delete(callback);
        if (set.size === 0) {
          if (chatWindowSizeTargets.get(row) === set) chatWindowSizeTargets.delete(row);
          try { if (chatWindowSizeObserver !== null) chatWindowSizeObserver.unobserve(row); } catch {}
        }
      };
    }

    function makeChatWindowGate(original, kind) {
      function ChatRowGate(props) {
        var gateRef = React.useRef(null);
        var rowRef = React.useRef(null);
        var heightRef = React.useRef(CHAT_WINDOW_ESTIMATES[kind] || 80);
        var activeState = React.useState(false);
        var active = activeState[0];
        var setActive = activeState[1];
        var bumpState = React.useState(0);
        var bump = bumpState[1];
        var marginPx = chatWindowMargin();
        var enabled = runtimeConfig.chatWindowEnabled !== false;

        React.useEffect(function () {
          var onChange = function () { bump(function (n) { return n + 1; }); };
          configChangeListeners.add(onChange);
          return function () { configChangeListeners.delete(onChange); };
        }, []);

        React.useEffect(function () {
          if (!enabled) return undefined;
          var el = gateRef.current;
          if (el === null || typeof el.closest !== "function") {
            setActive(true);
            return undefined;
          }
          var row = el.closest("[data-chat-flow-kind]");
          if (row === null) {
            setActive(true);
            return undefined;
          }
          rowRef.current = row;
          var disposed = false;
          var root = row.closest("[data-conversation-scroll]");
          var unobserve = observeChatVisibility(row, root, marginPx, function (intersecting) {
            if (!disposed) setActive(intersecting);
          });
          return function () {
            disposed = true;
            unobserve();
          };
        }, [marginPx, enabled]);

        useChatLayoutEffect(function () {
          var row = rowRef.current;
          if (!enabled || !active || row === null) return undefined;
          try {
            var h0 = row.getBoundingClientRect().height;
            if (h0 > 0) heightRef.current = h0;
          } catch {}
          return observeChatRowSize(row, function () {
            try {
              var next = row.getBoundingClientRect().height;
              if (next > 0) heightRef.current = next;
            } catch {}
          });
        }, [active, enabled]);

        if (!runtimeConfig.chatWindowEnabled) return h(original, props);
        var style = active
          ? { display: "contents" }
          : { display: "block", height: heightRef.current + "px" };
        return h("div", {
          ref: gateRef,
          className: "dsh-light-guard-chat-gate",
          "data-chat-window-state": active ? "active" : "paused",
          "data-chat-window-kind": kind,
          style: style
        }, active ? h(original, props) : null);
      }
      ChatRowGate.displayName = "LightGuardChatWindowGate(" + kind + ")";
      ChatRowGate[CHAT_WINDOW_GATE_MARK] = true;
      return ChatRowGate;
    }

    function wrapChatWindowEntries() {
      var slots = chatWindowRuntime.slots;
      if (!slots || typeof slots.entriesOfSlot !== "function") return;
      if (!runtimeConfig.chatWindowEnabled) return;
      var entries;
      try {
        entries = slots.entriesOfSlot("conversation.chat.node");
      } catch {
        return;
      }
      if (!entries) return;
      chatWindowState.entries = entries.length;
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        var key = entry && entry.options && entry.options.key;
        if (typeof key !== "string") continue;
        // Steering rows are matched by direct-child CSS; leave them untouched.
        if (key === "steering") continue;
        var original = entry.component;
        if (original === null || original === undefined || original[CHAT_WINDOW_GATE_MARK] === true) continue;
        if (chatWindowRuntime.touched.has(entry)) continue;
        var Gate = makeChatWindowGate(original, key);
        chatWindowRuntime.touched.set(entry, original);
        entry.component = Gate;
        chatWindowState.wraps += 1;
      }
      chatWindowState.status = "installed";
    }

    function stopChatWindow() {
      var rt = chatWindowRuntime;
      rt.started = false;
      for (var i = 0; i < rt.timers.length; i++) {
        try { clearTimeout(rt.timers[i]); } catch {}
      }
      rt.timers = [];
      if (typeof rt.unsubscribe === "function") {
        try { rt.unsubscribe(); } catch {}
        rt.unsubscribe = null;
      }
      rt.touched.forEach(function (original, entry) {
        try { entry.component = original; } catch {}
      });
      rt.touched.clear();
      chatWindowObserverPools.forEach(function (pool) {
        try { pool.io.disconnect(); } catch {}
      });
      chatWindowObserverPools.clear();
      if (chatWindowSizeObserver !== null) {
        try { chatWindowSizeObserver.disconnect(); } catch {}
      }
      chatWindowSizeObserver = null;
      chatWindowSizeTargets.clear();
      chatWindowState.status = "idle";
      chatWindowState.entries = 0;
      chatWindowState.wraps = 0;
      chatWindowState.marginPx = 0;
      rt.marginPx = 0;
    }

    function startChatWindow(marginPx) {
      var slots = chatWindowRuntime.slots;
      if (!slots || typeof slots.entriesOfSlot !== "function") {
        chatWindowState.status = slots ? "unavailable" : "idle";
        return;
      }
      var rt = chatWindowRuntime;
      rt.started = true;
      rt.marginPx = marginPx;
      chatWindowState.marginPx = marginPx;
      var delays = [0, 120, 400, 1000, 2500];
      for (var i = 0; i < delays.length; i++) {
        rt.timers.push(setTimeout(wrapChatWindowEntries, delays[i]));
      }
      try {
        if (typeof slots.subscribe === "function") {
          rt.unsubscribe = slots.subscribe("conversation.chat.node", wrapChatWindowEntries);
        }
      } catch {}
      wrapChatWindowEntries();
    }

    function syncChatWindowFeature() {
      var rt = chatWindowRuntime;
      if (!runtimeConfig.chatWindowEnabled) {
        if (rt.started) stopChatWindow();
        chatWindowState.status = "disabled";
        return;
      }
      var slots = rt.slots;
      if (!slots || typeof slots.entriesOfSlot !== "function") {
        if (rt.started) stopChatWindow();
        chatWindowState.status = slots ? "unavailable" : "idle";
        return;
      }
      var margin = chatWindowMargin();
      if (rt.started && rt.marginPx === margin) return;
      if (rt.started) stopChatWindow();
      startChatWindow(margin);
    }

    function probeChatWindowHits() {
      if (typeof document === "undefined") return { active: 0, paused: 0 };
      var active = 0;
      var paused = 0;
      try {
        active = document.querySelectorAll("[data-chat-window-state='active']").length;
        paused = document.querySelectorAll("[data-chat-window-state='paused']").length;
      } catch {}
      return { active: active, paused: paused };
    }

    applyCssOptimization(runtimeConfig);
    installStreamGuard();
    syncChatWindowFeature();

    try {
      if (typeof fetch === "function") {
        apiGet("config").then(function (res) {
          if (res && res.ok) {
            if (res.value) saveCachedConfig(res.value);
            updateHostStats(res.fastRead);
          }
        }).catch(function () {});
      }
    } catch {}

    function topHeavyDom(limit) {
      if (typeof document === "undefined") return [];
      var max = Math.max(1, Math.min(30, Number(limit) || 10));
      var all = document.querySelectorAll("div, section, main, aside, ul, ol, article");
      var list = [];
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        var cnt = el.getElementsByTagName("*").length;
        if (cnt >= 50) {
          list.push({
            tag: el.tagName.toLowerCase(),
            id: el.id || "",
            cls: String(el.className || "").slice(0, 60),
            descendants: cnt
          });
        }
      }
      list.sort(function (a, b) { return b.descendants - a.descendants; });
      return list.slice(0, max);
    }

    globalThis.__DSH_PERF_GUARD_SNAPSHOT__ = function () {
      var chatHits = probeChatWindowHits();
      return {
        version: VERSION,
        config: Object.assign({}, runtimeConfig),
        streamState: Object.assign({}, streamState),
        chatWindow: Object.assign({ enabled: !!runtimeConfig.chatWindowEnabled }, chatWindowState, chatHits),
        fastRead: Object.assign({ enabled: !!runtimeConfig.fastSessionReadEnabled }, hostFeatureStats.fastRead),
        cssActive: typeof document !== "undefined" && !!document.getElementById(STYLE_ELEMENT_ID)
      };
    };

    // ── 2.5) Module-level 30s LoAF Profiler (survives closing Settings modal!) ─
    var loafController = {
      obs: null,
      timer: null,
      listeners: new Set(),
      state: { running: false, supported: true, startedAt: null, finishedAt: null, frames: 0, totalMs: 0, topScripts: [] }
    };

    function emitLoaf() {
      var snap = Object.assign({}, loafController.state, { topScripts: loafController.state.topScripts.slice() });
      loafController.listeners.forEach(function (fn) {
        try { fn(snap); } catch {}
      });
    }

    function stopGlobalLoaf() {
      if (loafController.obs) {
        try { loafController.obs.disconnect(); } catch {}
        loafController.obs = null;
      }
      if (loafController.timer) {
        clearTimeout(loafController.timer);
        loafController.timer = null;
      }
      if (loafController.state.running) {
        loafController.state.running = false;
        loafController.state.finishedAt = new Date().toISOString();
        emitLoaf();
      }
    }

    function startGlobalLoaf(durationMs) {
      stopGlobalLoaf();
      var ms = Number(durationMs) || 30000;
      if (typeof PerformanceObserver !== "function") {
        loafController.state = { running: false, supported: false, startedAt: null, finishedAt: null, frames: 0, totalMs: 0, topScripts: [] };
        emitLoaf();
        return false;
      }
      var buckets = {};
      var frames = 0;
      var totalMs = 0;
      var obs = new PerformanceObserver(function (list) {
        var entries = list.getEntries();
        for (var i = 0; i < entries.length; i++) {
          var e = entries[i];
          frames++;
          totalMs += Math.round(e.duration || 0);
          var scripts = Array.isArray(e.scripts) ? e.scripts : [];
          if (scripts.length === 0) {
            buckets["(style / layout / browser)"] = (buckets["(style / layout / browser)"] || 0) + Math.round(e.duration || 0);
          } else {
            for (var j = 0; j < scripts.length; j++) {
              var src = String(scripts[j].sourceURL || scripts[j].invoker || "(anonymous)");
              var shortSrc = src.length > 70 ? "…" + src.slice(-68) : src;
              buckets[shortSrc] = (buckets[shortSrc] || 0) + Math.round(scripts[j].duration || e.duration || 0);
            }
          }
        }
        var top = Object.keys(buckets)
          .map(function (k) { return { name: k, ms: buckets[k] }; })
          .sort(function (a, b) { return b.ms - a.ms; })
          .slice(0, 6);
        loafController.state = Object.assign({}, loafController.state, {
          frames: frames,
          totalMs: totalMs,
          topScripts: top
        });
        emitLoaf();
      });
      try {
        obs.observe({ type: "long-animation-frame", buffered: false });
      } catch {
        try {
          obs.observe({ entryTypes: ["longtask"] });
        } catch {
          loafController.state = { running: false, supported: false, startedAt: null, finishedAt: null, frames: 0, totalMs: 0, topScripts: [] };
          emitLoaf();
          return false;
        }
      }
      loafController.obs = obs;
      loafController.state = { running: true, supported: true, startedAt: new Date().toISOString(), finishedAt: null, frames: 0, totalMs: 0, topScripts: [] };
      emitLoaf();
      loafController.timer = setTimeout(function () {
        stopGlobalLoaf();
      }, ms);
      return true;
    }

    globalThis.__DSH_PERF_GUARD__ = {
      version: VERSION,
      snapshot: globalThis.__DSH_PERF_GUARD_SNAPSHOT__,
      topHeavyDom: topHeavyDom,
      loaf: function () { return Object.assign({}, loafController.state); }
    };

    // ── 3) Performance Cockpit Settings UI ───────────────────────────────────
    var PRESET_CARDS = [
      {
        key: "light",
        icon: "🍃",
        title: "轻量无感",
        badge: "零流干预",
        desc: "仅启用 CSS 离屏、会话离屏卸载与在线快读，不介入消息流，最稳妥。"
      },
      {
        key: "heavy",
        icon: "🚀",
        title: "重度长会话",
        badge: "推荐",
        desc: "流窗口裁剪（100 条）+ 离屏卸载 + 在线快读 + CSS 离屏，适合多轮工具调用与长上下文。"
      },
      {
        key: "archive",
        icon: "📦",
        title: "海量历史档",
        badge: "治侧边栏",
        desc: "针对上千条历史对话堆积，在会话优化基础上侧重 14 天+ 冷归档与标题离线检索还原。"
      },
      {
        key: "debug",
        icon: "🔬",
        title: "插件排查档",
        badge: "揪元凶",
        desc: "侧重存储小文件膨胀体检、长驻提醒与插件增删前后 Δ 对比快照。"
      }
    ];

    function pad2(n) { return n < 10 ? "0" + n : String(n); }
    function formatLocalTime(isoOrMs) {
      if (!isoOrMs) return "";
      var d = new Date(isoOrMs);
      if (isNaN(d.getTime())) return String(isoOrMs).slice(5, 16).replace("T", " ");
      return pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    }
    function formatLocalDate(isoOrMs) {
      if (!isoOrMs) return "";
      var d = new Date(isoOrMs);
      if (isNaN(d.getTime())) return "";
      return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    function computeHealthScore(domNodes, scan) {
      if (!scan) return null;
      var score = 100;
      if (domNodes > 12000) score -= 28;
      else if (domNodes > 6000) score -= 14;
      else if (domNodes > 3000) score -= 5;
      if (scan.sessions.totalCount >= 1500) score -= 30;
      else if (scan.sessions.totalCount >= 500) score -= 15;
      else if (scan.sessions.totalCount >= 200) score -= 6;
      var crit = scan.warnings.filter(function (w) { return w.level === "critical"; }).length;
      var warn = scan.warnings.filter(function (w) { return w.level === "warn"; }).length;
      score -= Math.min(30, crit * 14 + warn * 6);
      return Math.max(12, Math.min(100, score));
    }

    function HealthGauge(props) {
      var score = props.score;
      var unscanned = score === null || score === undefined;
      var color = unscanned ? "rgba(128,128,128,0.55)" : score >= 80 ? "#10b981" : score >= 55 ? "#f59e0b" : "#ef4444";
      var label = unscanned ? "点击体检" : score >= 80 ? "状态流畅" : score >= 55 ? "略显偏重" : "建议减负";
      var arcLen = 125.6; // semicircle r=40 -> pi*40
      var filled = unscanned ? 0 : (score / 100) * arcLen;
      return h("div", { style: { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minWidth: "112px" } },
        h("svg", { width: 108, height: 64, viewBox: "0 0 108 64", style: { overflow: "visible" } },
          h("path", { d: "M 14 54 A 40 40 0 0 1 94 54", fill: "none", stroke: "rgba(128,128,128,0.22)", strokeWidth: 9, strokeLinecap: "round" }),
          filled > 0 ? h("path", { d: "M 14 54 A 40 40 0 0 1 94 54", fill: "none", stroke: color, strokeWidth: 9, strokeLinecap: "round", strokeDasharray: filled.toFixed(1) + " " + arcLen }) : null,
          h("text", { x: 54, y: 44, textAnchor: "middle", fill: "currentColor", fontSize: unscanned ? "18" : "21", fontWeight: "700", opacity: unscanned ? 0.45 : 1 }, unscanned ? "--" : String(score)),
          h("text", { x: 54, y: 58, textAnchor: "middle", fill: color, fontSize: "10", fontWeight: "600" }, label)
        )
      );
    }

    function Pill(props) {
      var bg = props.bg || "rgba(128,128,128,0.14)";
      var color = props.color || "inherit";
      return h("span", {
        style: {
          display: "inline-block",
          padding: "2px 8px",
          borderRadius: "999px",
          fontSize: "11px",
          fontWeight: 600,
          background: bg,
          color: color,
          lineHeight: 1.4,
          whiteSpace: "nowrap"
        }
      }, props.children);
    }

    function DeltaPill(props) {
      var cur = props.cur, prev = props.prev, prefix = props.prefix;
      if (typeof prev !== "number") {
        return h(Pill, null, prefix + " " + cur);
      }
      var d = cur - prev;
      if (d === 0) return h(Pill, null, prefix + " " + cur + " (±0)");
      var worse = d > 0;
      return h(Pill, {
        bg: worse ? "rgba(239,68,68,0.14)" : "rgba(16,185,129,0.14)",
        color: worse ? "#ef4444" : "#10b981"
      }, prefix + " " + cur + " (" + (d > 0 ? "+" + d : String(d)) + ")");
    }

    var surfaceCard = {
      border: "1px solid var(--dsh-border, rgba(128,128,128,0.18))",
      borderRadius: "12px",
      padding: "15px 17px",
      marginBottom: "12px",
      background: "var(--dsh-surface-2, rgba(128,128,128,0.035))",
      boxShadow: "0 1px 2px rgba(15,23,42,0.04)"
    };
    var btnBase = {
      padding: "6px 12px",
      borderRadius: "8px",
      border: "1px solid var(--dsh-border, rgba(128,128,128,0.26))",
      background: "transparent",
      color: "inherit",
      cursor: "pointer",
      fontSize: "12px",
      fontWeight: 500,
      transition: "all 0.15s ease"
    };
    var btnPrimary = Object.assign({}, btnBase, {
      background: "var(--dsh-accent, #2563eb)",
      color: "#ffffff",
      borderColor: "transparent",
      boxShadow: "0 1px 2px rgba(37,99,235,0.24)"
    });
    var kpiTile = {
      border: "1px solid var(--dsh-border, rgba(128,128,128,0.16))",
      borderRadius: "9px",
      padding: "8px 10px",
      background: "var(--dsh-surface-1, rgba(128,128,128,0.03))",
      fontVariantNumeric: "tabular-nums",
      minWidth: 0
    };

    function SettingsPanel() {
      var _tab = React.useState("overview"); // "overview" | "doctor" | "archive"
      var activeTab = _tab[0], setActiveTab = _tab[1];
      var _adv = React.useState(false);
      var showAdv = _adv[0], setShowAdv = _adv[1];
      var _exp = React.useState(false);
      var showExp = _exp[0], setShowExp = _exp[1];
      var _loaf = React.useState(function () { return Object.assign({}, loafController.state); });
      var loaf = _loaf[0], setLoaf = _loaf[1];

      var _cfg = React.useState(runtimeConfig);
      var cfg = _cfg[0], setCfg = _cfg[1];
      var _hostUp = React.useState(0);
      var hostUptimeSec = _hostUp[0], setHostUptimeSec = _hostUp[1];
      var _verInfo = React.useState({ hostVersion: "", diskVersion: "", reloadCount: 0 });
      var verInfo = _verInfo[0], setVerInfo = _verInfo[1];
      var _reloading = React.useState(false);
      var reloading = _reloading[0], setReloading = _reloading[1];
      var _msg = React.useState("");
      var msg = _msg[0], setMsg = _msg[1];
      var _scan = React.useState(null);
      var scan = _scan[0], setScan = _scan[1];
      var _scanning = React.useState(false);
      var scanning = _scanning[0], setScanning = _scanning[1];
      var _archiving = React.useState(false);
      var archiving = _archiving[0], setArchiving = _archiving[1];
      var _preview = React.useState(null);
      var preview = _preview[0], setPreview = _preview[1];
      var _includeSubagents = React.useState(false);
      var includeSubagents = _includeSubagents[0], setIncludeSubagents = _includeSubagents[1];
      var _selectedKeys = React.useState({});
      var selectedKeys = _selectedKeys[0], setSelectedKeys = _selectedKeys[1];
      var _archList = React.useState(null);
      var archList = _archList[0], setArchList = _archList[1];
      var _archQ = React.useState("");
      var archQ = _archQ[0], setArchQ = _archQ[1];
      var _snapLabel = React.useState("");
      var snapLabel = _snapLabel[0], setSnapLabel = _snapLabel[1];
      var _liveDom = React.useState({ domNodes: 0, longTasks: 0, maxLtMs: 0 });
      var liveDom = _liveDom[0], setLiveDom = _liveDom[1];
      var _srConfirm = React.useState(null); // "hero" | "doctor" | null
      var srConfirm = _srConfirm[0], setSrConfirm = _srConfirm[1];
      var _srState = React.useState(readSoftReloadState);
      var srState = _srState[0], setSrState = _srState[1];
      var _fastRead = React.useState(hostFeatureStats.fastRead);
      var fastRead = _fastRead[0], setFastRead = _fastRead[1];

      React.useEffect(function () {
        var alive = true;
        apiGet("config").then(function (res) {
          if (!alive || !res || !res.ok) return;
          if (res.value) {
            saveCachedConfig(res.value);
            setCfg(Object.assign({}, runtimeConfig));
          }
          if (res.fastRead) {
            updateHostStats(res.fastRead);
            setFastRead(Object.assign({}, hostFeatureStats.fastRead));
          }
          if (typeof res.hostUptimeSec === "number") setHostUptimeSec(res.hostUptimeSec);
          setVerInfo({
            hostVersion: res.hostVersion || "",
            diskVersion: res.diskVersion || "",
            reloadCount: Number(res.reloadCount) || 0
          });
        }).catch(function () {});

        apiGet("archive/list?q=").then(function (res) {
          if (alive && res && res.ok) setArchList(res);
        }).catch(function () {});

        var nodes = typeof document !== "undefined" ? document.querySelectorAll("*").length : 0;
        setLiveDom({ domNodes: nodes, longTasks: 0, maxLtMs: 0 });

        var obs = null;
        try {
          if (typeof PerformanceObserver === "function") {
            obs = new PerformanceObserver(function (list) {
              var entries = list.getEntries();
              if (!alive || !entries.length) return;
              setLiveDom(function (prev) {
                var maxD = prev.maxLtMs;
                for (var i = 0; i < entries.length; i++) {
                  if (entries[i].duration > maxD) maxD = Math.round(entries[i].duration);
                }
                return {
                  domNodes: document.querySelectorAll("*").length,
                  longTasks: prev.longTasks + entries.length,
                  maxLtMs: maxD
                };
              });
            });
            obs.observe({ entryTypes: ["longtask"] });
          }
        } catch {}

        var onLoafUpdate = function (next) { if (alive) setLoaf(next); };
        loafController.listeners.add(onLoafUpdate);
        setLoaf(Object.assign({}, loafController.state));

        return function () {
          alive = false;
          loafController.listeners.delete(onLoafUpdate);
          if (obs) try { obs.disconnect(); } catch {}
        };
      }, []);

      function persistConfig(next) {
        saveCachedConfig(next);
        setCfg(next);
        apiPost("config", { value: next }, "PUT").then(function (res) {
          if (res && res.ok && res.value) {
            saveCachedConfig(res.value);
            setCfg(Object.assign({}, runtimeConfig));
            setMsg("配置已保存（独立写入本插件目录，未触碰 cordis.patch.yml）");
          } else {
            setMsg("保存失败：" + ((res && res.reason) || "未知错误"));
          }
        }).catch(function (e) { setMsg("保存异常：" + e.message); });
      }

      function choosePreset(presetKey) {
        apiPost("config", { applyPreset: presetKey }, "POST").then(function (res) {
          if (res && res.ok && res.value) {
            saveCachedConfig(res.value);
            setCfg(Object.assign({}, runtimeConfig));
            setMsg("已切换至预设：" + presetKey);
          }
        }).catch(function (e) { setMsg("切换预设失败：" + e.message); });
      }

      function doScan(switchTab, silent) {
        setScanning(true);
        if (!silent) setMsg("正在只读体检 $DSH_HOME …");
        apiGet("scan").then(function (res) {
          setScanning(false);
          if (res && res.ok) {
            setScan(res.report);
            setLiveDom(function (p) {
              return Object.assign({}, p, { domNodes: document.querySelectorAll("*").length });
            });
            if (switchTab) setActiveTab("doctor");
            if (!silent) setMsg("体检完成（耗时 " + res.report.durationMs + " ms，发现 " + res.report.warnings.length + " 项提醒）");
          } else {
            if (!silent) setMsg("体检失败：" + ((res && res.reason) || "未知错误"));
          }
        }).catch(function (e) {
          setScanning(false);
          if (!silent) setMsg("体检异常：" + e.message);
        });
      }

      function previewItemKey(it) {
        return (it && it.workspace ? it.workspace : "") + "/" + (it && it.sessionId ? it.sessionId : "");
      }

      function doPreviewArchive(overrideIncludeSubagents) {
        var useSub = typeof overrideIncludeSubagents === "boolean" ? overrideIncludeSubagents : includeSubagents;
        setMsg("正在预览可归档历史会话…");
        apiPost("archive/preview", {
          minAgeDays: cfg.archiveMinAgeDays,
          minSizeMB: cfg.archiveMinSizeMB,
          includeSubagents: useSub
        }).then(function (res) {
          if (res && res.ok) {
            var nextSel = {};
            var allItems = Array.isArray(res.items) ? res.items : [];
            for (var i = 0; i < allItems.length; i++) {
              // Default-select regular sessions; keep subagents unchecked until user opts in
              if (!allItems[i].isSubagent) {
                nextSel[previewItemKey(allItems[i])] = true;
              }
            }
            setPreview(res);
            setSelectedKeys(nextSel);
            var skipSub = res.skipped && res.skipped.subagent ? ("，已跳过 " + res.skipped.subagent + " 个子代理会话") : "";
            setMsg("预览完成：命中 " + res.selectedCount + " 个会话（" + res.totalMB + " MB）" + skipSub);
          } else {
            setMsg("预览失败：" + ((res && res.reason) || "未知错误"));
          }
        }).catch(function (e) { setMsg("预览失败：" + e.message); });
      }

      function getCheckedArchiveItems() {
        if (!preview || !Array.isArray(preview.items)) return [];
        return preview.items.filter(function (it) { return !!selectedKeys[previewItemKey(it)]; });
      }

      function formatFailedReasons(res) {
        var summary = Array.isArray(res && res.failedSummary) ? res.failedSummary : null;
        if (summary && summary.length > 0) {
          return summary.map(function (s) { return s.reason + " ×" + s.count; }).join("，");
        }
        if (Array.isArray(res && res.failed) && res.failed.length > 0) {
          var map = {};
          for (var i = 0; i < res.failed.length; i++) {
            var r = (res.failed[i] && res.failed[i].reason) || "unknown";
            map[r] = (map[r] || 0) + 1;
          }
          return Object.keys(map).map(function (k) { return k + " ×" + map[k]; }).join("，");
        }
        return "";
      }

      function finishWithSidebarRefresh(baseMsg, shouldRefresh) {
        setMsg(baseMsg);
        if (!shouldRefresh) return;
        refreshHostSessionsList().then(function (refreshed) {
          if (!refreshed) {
            setMsg(baseMsg + "（如侧栏未更新，请点「软刷新前端界面」）");
          }
        });
      }

      function doRunArchive() {
        var chosen = getCheckedArchiveItems();
        if (archiving || chosen.length === 0) return;
        setArchiving(true);
        setMsg("正在安全冷归档 " + chosen.length + " 个已选会话（只移不删）…");
        apiPost("archive/run", { items: chosen }).then(function (res) {
          setArchiving(false);
          if (res && res.ok) {
            var failCount = Number(res.failedCount) || 0;
            var baseMsg;
            if (failCount > 0) {
              var detail = formatFailedReasons(res);
              baseMsg = "已安全归档 " + res.movedCount + " 个会话，失败/跳过 " + failCount + " 个" + (detail ? ("（原因：" + detail + "）") : "");
            } else {
              baseMsg = "已安全归档 " + res.movedCount + " 个会话到 sessions-archive/（随时可一键还原）";
            }
            setPreview(null);
            setSelectedKeys({});
            doScan(false, true);
            loadArchiveList(archQ);
            finishWithSidebarRefresh(baseMsg, Number(res.movedCount) > 0);
          } else {
            setMsg("归档失败：" + ((res && res.reason) || "未知错误"));
          }
        }).catch(function (e) {
          setArchiving(false);
          setMsg("归档异常：" + e.message);
        });
      }

      function loadArchiveList(q) {
        apiGet("archive/list?q=" + encodeURIComponent(q || "")).then(function (res) {
          if (res && res.ok) setArchList(res);
        }).catch(function () {});
      }

      function doRestoreOne(entry) {
        apiPost("archive/restore", { items: [{ workspace: entry.workspace, sessionId: entry.sessionId }] }).then(function (res) {
          if (res && res.ok && res.restoredCount > 0) {
            loadArchiveList(archQ);
            finishWithSidebarRefresh(
              "已成对还原会话「" + (entry.title || entry.sessionId) + "」及元数据缓存到热区",
              true
            );
          } else {
            setMsg("还原失败：" + JSON.stringify(res && res.failed));
          }
        }).catch(function (e) { setMsg("还原异常：" + e.message); });
      }

      function doSyncGhostCache() {
        setMsg("正在通过官方 workspaceRegistry 规范清理侧栏幽灵条目（只移不删）…");
        apiPost("archive/sync-cache", {}).then(function (res) {
          if (res && res.ok) {
            loadArchiveList(archQ);
            finishWithSidebarRefresh(
              "清理完成：侧栏摘除 " + (res.detachedFromSidebar || 0) + " 条幽灵会话 · 官方归档区清理 " +
              (res.removedFromOfficialArchive || 0) + " 条 · 归位缓存 " + (res.movedCount || 0) + " 个",
              (res.detachedFromSidebar || 0) > 0 || (res.movedCount || 0) > 0
            );
          } else {
            setMsg("清理失败：" + ((res && res.reason) || "未知错误"));
          }
        }).catch(function (e) { setMsg("清理异常：" + e.message); });
      }

      function doOpenFolder(relPath) {
        apiPost("open-folder", { relPath: relPath }).then(function (res) {
          if (res && res.ok) setMsg("已在系统文件管理器中打开：" + relPath);
          else setMsg("打开目录失败：" + ((res && res.reason) || "未知错误"));
        }).catch(function (e) { setMsg("打开目录异常：" + e.message); });
      }

      function doTakeSnapshot() {
        var curNodes = typeof document !== "undefined" ? document.querySelectorAll("*").length : liveDom.domNodes;
        setMsg("正在记录性能快照…");
        apiPost("snapshot", {
          label: snapLabel || "手动快照",
          domNodes: curNodes,
          longTasks: liveDom.longTasks,
          maxLtMs: liveDom.maxLtMs
        }).then(function (res) {
          if (res && res.ok) {
            var next = Object.assign({}, cfg, { snapshots: res.snapshots || [] });
            saveCachedConfig(next);
            setCfg(next);
            setSnapLabel("");
            setMsg("已记录快照：" + res.snapshot.label);
          } else {
            setMsg("记录快照失败：" + ((res && res.reason) || "未知错误"));
          }
        }).catch(function (e) { setMsg("记录快照异常：" + e.message); });
      }

      function doClearSnapshots() {
        apiPost("snapshot", { clear: true }).then(function (res) {
          if (res && res.ok) {
            var next = Object.assign({}, cfg, { snapshots: [] });
            saveCachedConfig(next);
            setCfg(next);
            setMsg("已清空对比快照");
          }
        }).catch(function () {});
      }

      function stopLoafProfiler() {
        stopGlobalLoaf();
        setMsg("已手动停止卡顿脚本采样，结果已保留");
      }

      function startLoafProfiler() {
        var ok = startGlobalLoaf(30000);
        if (ok) {
          setMsg("已开启 30 秒后台采样：现在可以关掉设置页去会话里滚动/切换，30 秒后自动停止并保留结果，回来即可查看");
        } else {
          setMsg("当前内核不支持 LoAF / LongTask 采样");
        }
      }

      function doHotReloadHost() {
        setReloading(true);
        setMsg("正在热重载本插件后端模块（不重启 DSH）…");
        apiPost("reload", {}).then(function (res) {
          setReloading(false);
          if (res && res.ok) {
            setVerInfo({
              hostVersion: res.hostVersion || "",
              diskVersion: res.diskVersion || "",
              reloadCount: Number(res.reloadCount) || 0
            });
            setMsg("热重载成功：后端业务模块已更新至 v" + res.hostVersion + "（累计热重载 " + res.reloadCount + " 次）");
          } else {
            setMsg("热重载失败：" + ((res && res.reason) || "未知错误"));
          }
        }).catch(function (e) {
          setReloading(false);
          setMsg("热重载异常：" + e.message);
        });
      }

      function readRendererMemory() {
        return readRendererMemoryNow();
      }

      function executeSoftReload() {
        var before = readRendererMemoryNow();
        var next = {
          status: "pending",
          attemptAt: Date.now(),
          beforeHeapMB: before.jsHeapUsedMB,
          beforeDom: before.domNodes
        };
        writeSoftReloadState(next);
        setSrState(next);
        // Clean teardown of our own resources before triggering reload
        try { if (loafController && typeof loafController.stop === "function") loafController.stop(); } catch {}
        try { var stEl = typeof document !== "undefined" && document.getElementById(STYLE_ELEMENT_ID); if (stEl && stEl.parentNode) stEl.parentNode.removeChild(stEl); } catch {}
        if (typeof window !== "undefined" && window.location) {
          setTimeout(function () { window.location.reload(); }, 60);
        }
      }

      function diagnoseMemory(rMem, hMem) {
        var frontHigh = (rMem && rMem.jsHeapUsedMB !== null && rMem.jsHeapUsedMB >= 250) || (rMem && rMem.domNodes >= 6000);
        var backHigh = !!(hMem && (hMem.rssMB >= 1200 || (hMem.uptimeHours >= 24 && hMem.rssMB >= 800)));
        if (frontHigh && !backHigh) {
          return {
            color: "#f59e0b",
            bg: "rgba(245,158,11,0.12)",
            badge: "压力偏向前台",
            suggestSoftReload: true,
            advice: "前端渲染进程（Chromium）堆内存或 DOM 偏高，而后端 Node 进程正常。点「软刷新前端界面」即可瞬间释放前端内存，无需重启整个 DSH，后台 Agent 任务不会中断。"
          };
        }
        if (!frontHigh && backHigh) {
          return {
            color: "#ef4444",
            bg: "rgba(239,68,68,0.12)",
            badge: "压力偏向后端",
            suggestSoftReload: false,
            advice: "后端 Node 宿主常驻内存（RSS）偏高，单纯刷新前端页面无法释放后端内存。建议等当前任务结束后正常重启一次 DSH，并用下方「插件前后性能对比快照」排查是否有常驻插件持续占用内存。"
          };
        }
        if (frontHigh && backHigh) {
          return {
            color: "#ef4444",
            bg: "rgba(239,68,68,0.12)",
            badge: "前后端均偏高",
            suggestSoftReload: true,
            advice: "前端渲染进程与后端 Node 内存均偏高。建议先冷归档超龄旧会话，并在无活跃任务时正常重启一次 DSH 彻底释放；若当前有后台任务不便重启，可先点「软刷新前端界面」缓解界面卡顿。"
          };
        }
        return {
          color: "#10b981",
          bg: "rgba(16,185,129,0.12)",
          badge: "内存占用正常",
          suggestSoftReload: false,
          advice: "前后端内存占用均处于正常区间，无需为内存重启 DSH。若仍偶发操作卡顿，可到「概览与预设 → 实验性功能」跑一次 30 秒卡顿脚本归因采样。"
        };
      }

      function doCopySummaryForAI() {
        if (!scan) return;
        var rMem = readRendererMemory();
        var hMem = scan.hostMemory || null;
        var cHits = cfg.cssOffscreenEnabled ? probeCssOffscreenHits() : null;
        var env = scan.environment || null;
        var heavyList = env && Array.isArray(env.heavyBundles) ? env.heavyBundles : [];
        var lines = [
          "[dsh-light-guard 只读体检摘要 v" + VERSION + "]",
          "注意：以下为客观观测数据；第三方插件 storages/ 与附件目录请勿直接删除，仅可按对应插件说明处理。",
          "- 体检时间: " + scan.scannedAt,
          "- 前端内存与 DOM: DOM=" + rMem.domNodes + (rMem.jsHeapUsedMB !== null ? (" | JS堆=" + rMem.jsHeapUsedMB + " MB") : "") + " | 流守卫=" + streamState.status + " | 当前预设=" + cfg.preset,
          "- CSS 离屏命中: " + (cHits ? ("侧栏 " + cHits.sidebar + " / 对话 " + cHits.chat + " / 步骤 " + cHits.steps) : "已关闭"),
          "- 后端宿主内存: " + (hMem ? ("RSS=" + hMem.rssMB + " MB | Node堆=" + hMem.heapUsedMB + " MB | 已运行=" + hMem.uptimeHours + " h") : ("已运行=" + (hostUptimeSec / 3600).toFixed(1) + " h")),
          "- 扩展与存储模式: " + (env ? ("已启用 " + (env.totalBundles || 0) + " 个扩展（高开销 " + heavyList.length + " 个" + (heavyList.length > 0 ? (": " + heavyList.map(function (b) { return b.label; }).join("、")) : "") + "）| 存储=" + (env.sqliteSessionStoreDetected ? "SQLite" : "JSONL")) : "未采集"),
          "- 活跃会话: " + scan.sessions.totalCount + " 个 (" + scan.sessions.totalMB + " MB)，其中 30 天前 " + scan.sessions.buckets.olderThan30d.count + " 个 (" + scan.sessions.buckets.olderThan30d.mb + " MB)，近 7 天 " + scan.sessions.buckets.recent7d.count + " 个",
          "- 冷归档库: " + (archList ? archList.totalCount + " 个 (" + archList.totalMB + " MB)" : "未加载"),
          "- 插件存储 Top 目录 (只读): " + scan.storages.dirs.slice(0, 6).map(function (d) { return d.name + "=" + d.files + "文件/" + d.mb + "MB"; }).join("; ")
        ];
        var text = lines.join("\n");
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
              setMsg("已复制客观体检摘要（已附安全边界说明，可直接发给 AI 辅助排查）");
            }).catch(function () {
              setMsg("复制失败，请检查剪贴板权限");
            });
          }
        } catch {
          setMsg("当前环境不支持剪贴板写入");
        }
      }

      function buildRecommendations() {
        if (!scan) return [];
        var recs = [];
        // 1. Own capability: reversible cold archive
        if (scan.sessions.buckets.olderThan30d.count >= 50 || scan.sessions.totalCount >= 300) {
          recs.push({
            id: "rec-archive",
            scope: "本插件功能",
            text: "发现 " + scan.sessions.buckets.olderThan30d.count + " 个 30 天前旧会话（" + scan.sessions.buckets.olderThan30d.mb + " MB），可先预览清单再可逆冷归档（只移不删）以减轻侧边栏压力。",
            actionLabel: "去预览归档 →",
            onAction: function () { setActiveTab("archive"); doPreviewArchive(); }
          });
        }
        // 2. Own capability: render optimization
        if (liveDom.domNodes > 5000 && (!cfg.streamGuardEnabled || !cfg.cssOffscreenEnabled)) {
          recs.push({
            id: "rec-heavy",
            scope: "本插件功能",
            text: "当前页面 DOM 节点较多（" + liveDom.domNodes.toLocaleString() + "），可切换「重度长会话」预设开启流瘦身与 CSS 离屏跳过。",
            actionLabel: "切换重度预设",
            onAction: function () { choosePreset("heavy"); }
          });
        }
        // 3. External observation (read-only, strictly no destructive suggestion)
        var heavyDirs = (scan.storages.dirs || []).filter(function (d) { return d.severity !== "ok"; }).slice(0, 2);
        for (var i = 0; i < heavyDirs.length; i++) {
          (function (d) {
            recs.push({
              id: "rec-stor-" + d.name,
              scope: "只读观测",
              text: "storages/" + d.name + " 当前含 " + d.files.toLocaleString() + " 个文件（" + d.mb + " MB），属外部存储数据，请勿直接删除，可按对应插件说明核查。",
              actionLabel: "打开目录",
              onAction: function () { doOpenFolder(d.relPath || ("storages/" + d.name)); }
            });
          })(heavyDirs[i]);
        }
        // 4. Heavy bundles observation (DSH 0.3.x)
        var heavyB = scan.environment && Array.isArray(scan.environment.heavyBundles) ? scan.environment.heavyBundles : [];
        if (heavyB.length >= 4) {
          recs.push({
            id: "rec-heavy-bundles",
            scope: "只读观测",
            text: "当前同时启用了 " + heavyB.length + " 个高开销扩展（" + heavyB.map(function (b) { return b.label; }).join("、") + "），若感觉界面偏卡，可在插件页按需关闭暂不使用的扩展。",
            actionLabel: null
          });
        }
        // 5. Host uptime observation
        if (hostUptimeSec >= 43200) {
          recs.push({
            id: "rec-uptime",
            scope: "只读观测",
            text: "宿主已连续运行 " + (hostUptimeSec / 3600).toFixed(1) + " 小时，若界面偏涩，可在无活跃任务时正常重启一次 DSH 释放内存。",
            actionLabel: null
          });
        }
        return recs;
      }

      var healthScore = computeHealthScore(liveDom.domNodes, scan);
      var recommendations = buildRecommendations();
      var streamBadge = !cfg.streamGuardEnabled
        ? { text: "流瘦身已关", bg: "rgba(128,128,128,0.16)", color: "inherit" }
        : streamState.status === "yielded-to-lag-guard"
          ? { text: "避让 dsh-lag-guard 共存", bg: "rgba(59,130,246,0.16)", color: "#3b82f6" }
          : streamState.status === "installed"
            ? { text: "流守卫已生效", bg: "rgba(16,185,129,0.16)", color: "#10b981" }
            : { text: "流守卫待命", bg: "rgba(245,158,11,0.16)", color: "#f59e0b" };
      var cssHits = cfg.cssOffscreenEnabled ? probeCssOffscreenHits() : null;
      var cssBadge = !cfg.cssOffscreenEnabled
        ? null
        : (cssHits && (cssHits.sidebar > 0 || cssHits.chat > 0))
          ? {
              text: "CSS 离屏：侧栏 " + cssHits.sidebar + " / 对话 " + cssHits.chat + (cssHits.steps > 0 ? (" · 步骤 " + cssHits.steps) : ""),
              bg: "rgba(16,185,129,0.14)",
              color: "#10b981"
            }
          : { text: "CSS 离屏：当前页 0 命中", bg: "rgba(245,158,11,0.16)", color: "#f59e0b" };
      var chatHits = probeChatWindowHits();
      var chatWindowOn = cfg.chatWindowEnabled !== false;
      var chatWindowBadge = !chatWindowOn
        ? { text: "离屏卸载已关", bg: "rgba(128,128,128,0.16)", color: "inherit" }
        : chatWindowState.status === "unavailable"
          ? { text: "离屏卸载不可用", bg: "rgba(245,158,11,0.16)", color: "#f59e0b" }
          : chatHits.paused > 0
            ? { text: "离屏卸载：暂停 " + chatHits.paused + " 行", bg: "rgba(16,185,129,0.16)", color: "#10b981" }
            : { text: "离屏卸载已启用", bg: "rgba(59,130,246,0.16)", color: "#3b82f6" };
      var fastReadOn = cfg.fastSessionReadEnabled !== false;
      var fastReadInfo = fastRead || hostFeatureStats.fastRead;
      var fastReadBadge = !fastReadOn
        ? { text: "在线快读已关", bg: "rgba(128,128,128,0.16)", color: "inherit" }
        : !fastReadInfo || fastReadInfo.installed === false
          ? { text: "在线快读待命", bg: "rgba(245,158,11,0.16)", color: "#f59e0b" }
          : fastReadInfo.liveHits > 0
            ? {
                text: "在线快读：命中 " + fastReadInfo.liveHits + " 次 · 均 " + (fastReadInfo.totalMs / fastReadInfo.liveHits).toFixed(1) + " ms",
                bg: "rgba(16,185,129,0.16)",
                color: "#10b981"
              }
            : { text: "在线快读已生效", bg: "rgba(16,185,129,0.16)", color: "#10b981" };

      var maxStorageFiles = 1;
      if (scan && scan.storages && scan.storages.dirs && scan.storages.dirs.length > 0) {
        maxStorageFiles = Math.max(1, scan.storages.dirs[0].files);
      }

      var tabs = [
        { id: "overview", label: "概览与预设" },
        { id: "session", label: "会话优化" },
        { id: "doctor", label: "体检与快照" + (scan && scan.warnings.length > 0 ? " (" + scan.warnings.length + ")" : "") },
        { id: "archive", label: "冷归档库" + (archList ? " (" + archList.totalCount + ")" : "") }
      ];

      var heroIsDesktop = typeof window !== "undefined" && window.location && window.location.protocol === "dsh-app:";
      var heroSr = readSoftReloadState();
      var heroSrFailed = heroSr && heroSr.status === "failed";
      var heroSrVerified = heroSr && heroSr.status === "verified";

      function renderSoftReloadConfirmBox(isDesktopEnv, verifiedEnv) {
        return h("div", { style: { marginTop: "10px", fontSize: "12px", padding: "10px 12px", borderRadius: "8px", background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.4)", lineHeight: 1.6 } },
          h("div", { style: { fontWeight: 700, marginBottom: "4px", color: "#f59e0b" } },
            isDesktopEnv && !verifiedEnv ? "使用前必看（请花 3 秒确认，别担心数据安全）" : "确认立即软刷新前端界面？"
          ),
          h("div", null, "1. 作用：仅重载前端界面释放 Chromium 渲染内存，不重启后端、不中断后台正在运行的 Agent 任务；输入栏未发送的草稿请先复制保存。"),
          isDesktopEnv && !verifiedEnv
            ? h("div", null, "2. 兼容提醒：如果您装了多个第三方插件，个别插件在桌面端重载时可能触发 web-boot 报错弹窗。")
            : null,
          isDesktopEnv && !verifiedEnv
            ? h("div", null, "3. 万一弹窗别慌：您的数据、会话和插件绝对不会丢失——直接点弹窗里的「重启」（不要点「禁用第三方插件」），几秒即可恢复正常；本插件会自动记住冲突，后续不再推荐。")
            : null,
          h("div", { style: { display: "flex", gap: "8px", marginTop: "8px" } },
            h("button", { style: btnPrimary, onClick: executeSoftReload }, "我已知晓，开始软刷新"),
            h("button", { style: btnBase, onClick: function () { setSrConfirm(null); } }, "取消")
          )
        );
      }

      return h("div", { style: { fontSize: "13px", lineHeight: 1.5, maxWidth: "820px" } },

        // ── Hero Performance Cockpit ──
        h("div", {
          style: Object.assign({}, surfaceCard, {
            background: "linear-gradient(135deg, rgba(37,99,235,0.08) 0%, rgba(16,185,129,0.05) 100%)",
            padding: "16px 18px"
          })
        },
          h("div", { style: { display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap" } },
            h(HealthGauge, { score: healthScore }),
            h("div", { style: { flex: 1, minWidth: "240px" } },
              h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "6px" } },
                h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
                  h("span", { style: { fontSize: "16px", fontWeight: 700 } }, "轻量护航"),
                  h(Pill, null, "v" + VERSION),
                  h(Pill, { bg: streamBadge.bg, color: streamBadge.color }, streamBadge.text),
                  cssBadge ? h(Pill, { bg: cssBadge.bg, color: cssBadge.color }, cssBadge.text) : null,
                  h(Pill, { bg: chatWindowBadge.bg, color: chatWindowBadge.color }, chatWindowBadge.text),
                  h(Pill, { bg: fastReadBadge.bg, color: fastReadBadge.color }, fastReadBadge.text),
                  (verInfo.hostVersion && verInfo.hostVersion !== VERSION) || (verInfo.diskVersion && verInfo.hostVersion && verInfo.diskVersion !== verInfo.hostVersion)
                    ? h(Pill, { bg: "rgba(245,158,11,0.18)", color: "#f59e0b" }, "后端 v" + (verInfo.hostVersion || "旧版") + " · 待热重载/重启")
                    : null
                ),
              ),
              h("div", { style: { fontSize: "12px", opacity: 0.78, marginBottom: "10px" } },
                "零后台轮询 · 在线会话快读 · 聊天行离屏卸载 · 流瘦身与内容裁剪 · 前后端内存归因 · 可逆冷归档"
              ),
              h("div", { style: { display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "8px" } },
                h("div", { style: kpiTile },
                  h("div", { style: { fontSize: "11px", opacity: 0.68 } }, "页面 DOM 节点"),
                  h("div", { style: { fontSize: "15px", fontWeight: 700 } }, liveDom.domNodes.toLocaleString())
                ),
                h("div", { style: kpiTile },
                  h("div", { style: { fontSize: "11px", opacity: 0.68 } }, "活跃会话数"),
                  h("div", { style: { fontSize: "15px", fontWeight: 700 } }, scan ? (scan.sessions.totalCount + " 个") : "待体检")
                ),
                h("div", { style: kpiTile },
                  h("div", { style: { fontSize: "11px", opacity: 0.68 } }, "冷归档库"),
                  h("div", { style: { fontSize: "15px", fontWeight: 700 } }, archList ? (archList.totalCount + " 个") : "—")
                ),
                h("div", { style: kpiTile },
                  h("div", { style: { fontSize: "11px", opacity: 0.68 } }, "宿主已运行"),
                  h("div", { style: { fontSize: "15px", fontWeight: 700 } }, (hostUptimeSec / 3600).toFixed(1) + " h")
                )
              )
            )
          ),
          // ── Dedicated Quick Action Bar below KPIs ──
          h("div", {
            style: {
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "10px",
              flexWrap: "wrap",
              marginTop: "12px",
              paddingTop: "11px",
              borderTop: "1px solid rgba(128,128,128,0.14)"
            }
          },
            h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
              h("button", {
                style: Object.assign({}, btnPrimary, { padding: "7px 16px", fontWeight: 600 }),
                disabled: scanning,
                onClick: function () { doScan(true); }
              }, scanning ? "扫描中…" : "立即体检"),
              h("button", {
                style: Object.assign({}, btnBase, {
                  padding: "7px 14px",
                  fontWeight: 600,
                  borderColor: heroSrFailed ? "rgba(245,158,11,0.5)" : "rgba(59,130,246,0.45)",
                  background: heroSrFailed ? "rgba(245,158,11,0.1)" : "rgba(59,130,246,0.09)",
                  color: heroSrFailed ? "#f59e0b" : "#3b82f6"
                }),
                onClick: function () { setSrConfirm(srConfirm === "hero" ? null : "hero"); }
              }, (heroSrFailed ? "↻ 重新测试软刷新" : "↻ 软刷新前端界面") + (heroSrVerified ? " ✓" : ""))
            ),
            h("div", { style: { fontSize: "11px", opacity: 0.72 } },
              heroSrVerified && typeof heroSr.beforeDom === "number" && typeof heroSr.afterDom === "number"
                ? ("✓ 上次软刷新：DOM " + heroSr.beforeDom.toLocaleString() + " → " + heroSr.afterDom.toLocaleString())
                : heroSrFailed
                  ? "⚠ 上次软刷新异常，建议正常重启 DSH"
                  : "软刷新仅重载界面，不中断后台任务"
            )
          ),
          srConfirm === "hero" ? renderSoftReloadConfirmBox(heroIsDesktop, heroSrVerified) : null,
          // Indeterminate progress bar during long-running scan/archive (zero polling when idle)
          (scanning || archiving)
            ? h("div", { style: { marginTop: "10px" }, role: "progressbar", "aria-busy": "true", "aria-label": scanning ? "正在体检" : "正在归档" },
                h("style", null, "@keyframes dshLgIndet{0%{transform:translateX(-100%)}100%{transform:translateX(350%)}}"),
                h("div", { style: { height: "4px", borderRadius: "999px", background: "rgba(59,130,246,0.16)", overflow: "hidden", position: "relative" } },
                  h("div", { style: { width: "35%", height: "100%", borderRadius: "999px", background: "#3b82f6", animation: "dshLgIndet 1.2s ease-in-out infinite" } })
                ),
                h("div", { style: { fontSize: "11px", opacity: 0.72, marginTop: "4px" } },
                  scanning ? "正在并发只读扫描 sessions/、storages/ 与 profile 扩展清单…" : "正在安全移动旧会话至 sessions-archive/（只移不删）…"
                )
              )
            : null
        ),

        // Long uptime gentle reminder
        cfg.longUptimeWarnEnabled && hostUptimeSec >= 43200
          ? h("div", { style: Object.assign({}, surfaceCard, { borderColor: "#f59e0b", background: "rgba(245,158,11,0.08)", padding: "10px 14px", fontSize: "12px" }) },
              "⏱ 宿主已连续运行 " + (hostUptimeSec / 3600).toFixed(1) + " 小时。若感觉界面发涩，建议在无活跃任务时正常重启一次以释放累积内存。"
            )
          : null,

        // Status toast banner
        msg ? (function () {
          var isErr = /失败|异常|未找到|错误/.test(msg);
          var isOk = !isErr && /成功|完成|已复制|已切换|已还原|已归档|已保存|已清空/.test(msg);
          var tone = isErr ? "#ef4444" : isOk ? "#10b981" : "#3b82f6";
          var toneBg = isErr ? "rgba(239,68,68,0.1)" : isOk ? "rgba(16,185,129,0.1)" : "rgba(59,130,246,0.1)";
          return h("div", {
            style: {
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "10px",
              padding: "8px 12px",
              marginBottom: "12px",
              borderRadius: "8px",
              background: toneBg,
              borderLeft: "3px solid " + tone,
              fontSize: "12px"
            }
          },
            h("span", null, msg),
            h("button", {
              onClick: function () { setMsg(""); },
              title: "关闭提示",
              style: { border: "none", background: "transparent", color: "inherit", opacity: 0.65, cursor: "pointer", fontSize: "14px", lineHeight: 1, padding: "0 4px" }
            }, "×")
          );
        })() : null,

        // ── 3 Segmented Tabs ──
        h("div", {
          style: {
            display: "flex",
            gap: "6px",
            padding: "4px",
            borderRadius: "9px",
            background: "var(--dsh-surface-2, rgba(128,128,128,0.08))",
            marginBottom: "12px"
          }
        },
          tabs.map(function (t) {
            var active = activeTab === t.id;
            return h("button", {
              key: t.id,
              onClick: function () { setActiveTab(t.id); },
              style: {
                flex: 1,
                padding: "7px 10px",
                borderRadius: "7px",
                border: "none",
                cursor: "pointer",
                fontSize: "12px",
                fontWeight: active ? 600 : 500,
                background: active ? "var(--dsh-accent, #2563eb)" : "transparent",
                color: active ? "#ffffff" : "inherit",
                opacity: active ? 1 : 0.78,
                boxShadow: active ? "0 1px 3px rgba(37,99,235,0.28)" : "none",
                transition: "all 0.15s ease"
              }
            }, t.label);
          })
        ),

        // ── TAB 1: Overview & 2x2 Preset Cards ──
        activeTab === "overview" ? h("div", null,
          // Measured Impact Feedback Strip (100% real metrics, never fabricated)
          h("div", {
            style: Object.assign({}, surfaceCard, {
              background: "rgba(16,185,129,0.06)",
              borderColor: "rgba(16,185,129,0.24)",
              padding: "11px 14px"
            })
          },
            h("div", { style: { fontWeight: 600, fontSize: "12px", marginBottom: "6px", color: "#10b981" } },
              "已采取措施的实测减负效果（仅展示真实统计，绝不虚构）"
            ),
            h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "8px", fontSize: "12px" } },
              h("div", { style: kpiTile },
                h("div", { style: { fontSize: "11px", opacity: 0.7 } }, "冷归档已减轻侧边栏"),
                archList && archList.totalCount > 0
                  ? h("div", { style: { fontWeight: 600 } },
                      "移出 " + archList.totalCount.toLocaleString() + " 个会话 (" + archList.totalMB + " MB)" +
                      (scan && (scan.sessions.totalCount + archList.totalCount) > 0
                        ? " · 占比 -" + Math.round((archList.totalCount / (scan.sessions.totalCount + archList.totalCount)) * 100) + "%"
                        : "")
                    )
                  : h("div", { style: { opacity: 0.65 } }, "尚未归档旧会话")
              ),
              h("div", { style: kpiTile },
                h("div", { style: { fontSize: "11px", opacity: 0.7 } }, "本次流瘦身实测拦截"),
                streamState.clampedRequests > 0 || streamState.toolsCharsDropped > 0 || streamState.trimmedChars > 0
                  ? h("div", { style: { fontWeight: 600 } },
                      "收紧 " + streamState.clampedRequests + " 次大窗口 · 裁减 " +
                      Math.round((streamState.toolsCharsDropped + streamState.trimmedChars) / 1024) + " KB 渲染载荷"
                    )
                  : h("div", { style: { opacity: 0.65 } },
                      streamState.status === "yielded-to-lag-guard"
                        ? "已由 dsh-lag-guard 接管"
                        : cfg.streamGuardEnabled ? "待命（打开长会话时自动生效）" : "当前已关闭"
                    )
              ),
              h("div", { style: kpiTile },
                h("div", { style: { fontSize: "11px", opacity: 0.7 } }, "会话离屏卸载"),
                chatWindowOn
                  ? h("div", { style: { fontWeight: 600 } },
                      "已暂停 " + chatHits.paused + " 行 · 挂载 " + chatHits.active + " 行" +
                      (chatWindowState.status === "unavailable" ? "（当前页不可用）" : "")
                    )
                  : h("div", { style: { opacity: 0.65 } }, "当前已关闭")
              ),
              h("div", { style: kpiTile },
                h("div", { style: { fontSize: "11px", opacity: 0.7 } }, "在线会话快读（Host）"),
                fastReadOn
                  ? h("div", { style: { fontWeight: 600 } },
                      fastReadInfo && fastReadInfo.installed !== false
                        ? (fastReadInfo.liveHits > 0
                            ? "命中 " + fastReadInfo.liveHits + " 次 · 平均 " + (fastReadInfo.totalMs / fastReadInfo.liveHits).toFixed(1) + " ms"
                            : "已生效，等待回合结束读取")
                        : "已启用，等待宿主补丁生效"
                    )
                  : h("div", { style: { opacity: 0.65 } }, "当前已关闭")
              ),
              h("div", { style: kpiTile },
                h("div", { style: { fontSize: "11px", opacity: 0.7 } }, "快照累计变化（首条 vs 最新）"),
                cfg.snapshots && cfg.snapshots.length >= 2
                  ? (function () {
                      var first = cfg.snapshots[0];
                      var last = cfg.snapshots[cfg.snapshots.length - 1];
                      return h("div", { style: { display: "flex", gap: "4px", flexWrap: "wrap", marginTop: "2px" } },
                        h(DeltaPill, { prefix: "会话", cur: last.sessionsCount, prev: first.sessionsCount }),
                        h(DeltaPill, { prefix: "DOM", cur: last.domNodes, prev: first.domNodes })
                      );
                    })()
                  : h("div", { style: { opacity: 0.65 } }, "拍满 2 张快照后自动对比")
              )
            )
          ),

          h("div", { style: surfaceCard },
            h("div", { style: { fontWeight: 600, marginBottom: "10px" } }, "选择一套适合你的预设（点选即生效）"),
            h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "10px", marginBottom: "12px" } },
              PRESET_CARDS.map(function (card) {
                var active = cfg.preset === card.key;
                return h("div", {
                  key: card.key,
                  onClick: function () { choosePreset(card.key); },
                  style: {
                    border: active ? "1.5px solid var(--dsh-accent, #2563eb)" : "1px solid var(--dsh-border, rgba(128,128,128,0.24))",
                    borderRadius: "9px",
                    padding: "11px 13px",
                    cursor: "pointer",
                    background: active ? "rgba(37,99,235,0.09)" : "var(--dsh-surface-1, rgba(128,128,128,0.02))"
                  }
                },
                  h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" } },
                    h("span", { style: { fontWeight: 600, fontSize: "13px" } }, card.icon + " " + card.title),
                    active
                      ? h(Pill, { bg: "var(--dsh-accent, #2563eb)", color: "#fff" }, "当前生效 ✓")
                      : h(Pill, null, card.badge)
                  ),
                  h("div", { style: { fontSize: "12px", opacity: 0.78 } }, card.desc)
                );
              })
            ),
            // Quick toggles
            h("div", { style: { display: "flex", flexWrap: "wrap", gap: "14px", paddingTop: "8px", borderTop: "1px solid rgba(128,128,128,0.16)", fontSize: "12px" } },
              h("label", { style: { cursor: "pointer" } },
                h("input", {
                  type: "checkbox",
                  checked: !!cfg.cssOffscreenEnabled,
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", cssOffscreenEnabled: e.target.checked })); }
                }), " CSS 离屏跳过渲染"
              ),
              h("label", { style: { cursor: "pointer" } },
                h("input", {
                  type: "checkbox",
                  checked: !!cfg.hangModeEnabled,
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", hangModeEnabled: e.target.checked })); }
                }), " 挂机减负模式（暂停动画）"
              ),
              h("label", { style: { cursor: "pointer" } },
                h("input", {
                  type: "checkbox",
                  checked: !!cfg.streamGuardEnabled,
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", streamGuardEnabled: e.target.checked })); }
                }), " 会话流瘦身"
              ),
              h("label", { style: { cursor: "pointer" } },
                h("input", {
                  type: "checkbox",
                  checked: cfg.chatWindowEnabled !== false,
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", chatWindowEnabled: e.target.checked })); }
                }), " 会话离屏卸载"
              ),
              h("label", { style: { cursor: "pointer" } },
                h("input", {
                  type: "checkbox",
                  checked: cfg.fastSessionReadEnabled !== false,
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", fastSessionReadEnabled: e.target.checked })); }
                }), " 在线会话快读"
              )
            )
          ),

          // Collapsible Advanced Tuning Drawer
          h("div", { style: surfaceCard },
            h("div", {
              onClick: function () { setShowAdv(!showAdv); },
              style: { display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", fontWeight: 600 }
            },
              h("span", null, "高级参数微调" + (cfg.preset === "custom" ? "（自定义）" : "")),
              h("span", { style: { opacity: 0.7, fontSize: "12px" } }, showAdv ? "收起 ▴" : "展开 ▾")
            ),
            showAdv ? h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "10px", marginTop: "12px", fontSize: "12px" } },
              h("label", null, "首页消息上限 (10-500): ",
                h("input", {
                  type: "number", min: 10, max: 500, value: cfg.maxMessages, style: { width: "70px", marginLeft: "4px" },
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", maxMessages: Number(e.target.value) || 120 })); }
                })
              ),
              h("label", null, "工具输出截断 (字符, 0=不截): ",
                h("input", {
                  type: "number", min: 0, max: 500000, step: 4096, value: cfg.maxToolResultChars, style: { width: "86px", marginLeft: "4px" },
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", maxToolResultChars: Number(e.target.value) || 0 })); }
                })
              ),
              h("label", null, "工具 Schema 上限 (字符): ",
                h("input", {
                  type: "number", min: 0, max: 1000000, step: 10000, value: cfg.maxHeaderToolsChars, style: { width: "86px", marginLeft: "4px" },
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", maxHeaderToolsChars: Number(e.target.value) || 0 })); }
                })
              ),
              h("label", null, "工具参数截断 (字符, 0=不截): ",
                h("input", {
                  type: "number", min: 0, max: 500000, step: 4096, value: cfg.maxToolCallArgsChars, style: { width: "86px", marginLeft: "4px" },
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", maxToolCallArgsChars: Number(e.target.value) || 0 })); }
                })
              ),
              h("label", null, "最少保留消息 (minMessages): ",
                h("input", {
                  type: "number", min: 0, max: 500, value: cfg.minMessages, style: { width: "70px", marginLeft: "4px" },
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", minMessages: Number(e.target.value) || 0 })); }
                })
              ),
              h("label", null, "最少保留轮次 (minTurns): ",
                h("input", {
                  type: "number", min: 1, max: 20, value: cfg.minTurns, style: { width: "70px", marginLeft: "4px" },
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", minTurns: Number(e.target.value) || 1 })); }
                })
              ),
              h("label", null, "默认归档早于 (天): ",
                h("input", {
                  type: "number", min: 0, max: 3650, value: cfg.archiveMinAgeDays, style: { width: "70px", marginLeft: "4px" },
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", archiveMinAgeDays: Number(e.target.value) || 0 })); }
                })
              )
            ) : null
          ),

          // Collapsible Experimental Features Drawer (all OFF by default)
          h("div", {
            style: Object.assign({}, surfaceCard, {
              borderStyle: "dashed",
              borderColor: "rgba(245,158,11,0.45)"
            })
          },
            h("div", {
              onClick: function () { setShowExp(!showExp); },
              style: { display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", fontWeight: 600 }
            },
              h("span", null, "实验性功能（默认关闭 · 按需启用）"),
              h("span", { style: { opacity: 0.7, fontSize: "12px" } }, showExp ? "收起 ▴" : "展开 ▾")
            ),
            showExp ? h("div", { style: { marginTop: "10px", fontSize: "12px", display: "flex", flexDirection: "column", gap: "10px" } },
              h("div", { style: { opacity: 0.78, fontSize: "11px" } },
                "以下选项面向愿意以少量视觉或交互权衡换取更低 CPU/GPU 占用的用户；全部不改核心文件、随时可一键关闭。"
              ),
              h("label", { style: { cursor: "pointer" } },
                h("input", {
                  type: "checkbox",
                  checked: !!cfg.expGpuLiteEnabled,
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { expGpuLiteEnabled: e.target.checked })); }
                }), " ", h("b", null, "代码块限高与隔离"), " — 将超长代码块 `<pre>` 限高为 280px 并加 `contain: content`，减少超长代码渲染重排（零全局通配符开销）"
              ),
              h("label", { style: { cursor: "pointer" } },
                h("input", {
                  type: "checkbox",
                  checked: !!cfg.expUltraLeanEnabled,
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { expUltraLeanEnabled: e.target.checked })); }
                }), " ", h("b", null, "激进渲染裁剪"), " — 将首页历史窗口压至 ≤40 条、单条工具输出显示截断至 4,096 字符（不改落盘日志与模型上下文）"
              ),
              h("div", { style: { paddingTop: "8px", borderTop: "1px solid rgba(128,128,128,0.18)" } },
                h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "6px" } },
                  h("span", null, h("b", null, "30 秒卡顿脚本归因采样（LoAF）"), " — 仅在点击后采样 30 秒，自动停止"),
                  loaf.running
                    ? h("button", { style: btnBase, onClick: stopLoafProfiler }, "停止采样 (" + loaf.frames + " 帧)")
                    : h("button", { style: btnPrimary, onClick: startLoafProfiler }, "开始 30 秒采样")
                ),
                !loaf.supported
                  ? h("div", { style: { opacity: 0.7, fontSize: "11px" } }, "当前内核不支持 LoAF / LongTask 采样。")
                  : loaf.topScripts.length > 0
                    ? h("div", { style: { fontFamily: "monospace", fontSize: "11px", background: "rgba(128,128,128,0.06)", padding: "6px 8px", borderRadius: "6px" } },
                        h("div", { style: { marginBottom: "4px", opacity: 0.8 } },
                          (loaf.running ? "采样中：" : "上次采样结果" + (loaf.finishedAt ? " (" + formatLocalTime(loaf.finishedAt) + ")" : "") + "：") +
                          "捕获 " + loaf.frames + " 次长帧，总阻塞 " + loaf.totalMs + " ms："
                        ),
                        loaf.topScripts.map(function (s) {
                          return h("div", { key: s.name }, "• " + s.ms + " ms — " + s.name);
                        })
                      )
                    : h("div", { style: { opacity: 0.7, fontSize: "11px" } },
                        loaf.running
                          ? "正在采样中，请直接关闭设置页去会话里滚动/切换，30 秒后自动停止并保留结果…"
                          : loaf.finishedAt
                            ? "上次采样（" + formatLocalTime(loaf.finishedAt) + "）未捕获到 >50ms 长帧，界面很流畅。"
                            : "点击后可直接关闭设置页去会话里操作，30 秒后自动停止并保留结果，回来即可查看。"
                      )
              ),
              h("div", { style: { paddingTop: "8px", borderTop: "1px solid rgba(128,128,128,0.18)" } },
                h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
                  h("div", null,
                    h("b", null, "本插件后端模块热重载（不重启 DSH）"),
                    h("div", { style: { opacity: 0.72, fontSize: "11px" } },
                      "当前版本：前端 v" + VERSION + " ｜ 后端 " + (verInfo.hostVersion ? "v" + verInfo.hostVersion : "旧版未上报") +
                      (verInfo.diskVersion ? " ｜ 磁盘 v" + verInfo.diskVersion : "") +
                      "（仅热替换本插件业务模块；新增路由路径仍需重启 DSH）"
                    )
                  ),
                  h("button", { style: btnBase, disabled: reloading, onClick: doHotReloadHost }, reloading ? "重载中…" : "热重载后端模块")
                )
              )
            ) : null
          )
        ) : null,

        // ── TAB: Session UI optimizations (merged plugins at a glance) ──
        activeTab === "session" ? (function () {
          var hits = probeChatWindowHits();
          var cssNow = probeCssOffscreenHits();
          var fr = fastReadInfo || {};
          var avgMs = fr.liveHits > 0 ? (fr.totalMs / fr.liveHits).toFixed(2) : "—";
          var chatMargin = typeof cfg.chatWindowMarginPx === "number" ? cfg.chatWindowMarginPx : 1200;
          var statTile = function (label, value) {
            return h("div", { style: kpiTile },
              h("div", { style: { fontSize: "11px", opacity: 0.7 } }, label),
              h("div", { style: { fontWeight: 600, fontSize: "13px" } }, value)
            );
          };
          return h("div", null,
            h("div", { style: surfaceCard },
              h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "6px" } },
                h("span", { style: { fontWeight: 600 } }, "在线会话快读（Host · readSession 快路径）"),
                h(Pill, { bg: fastReadBadge.bg, color: fastReadBadge.color }, fastReadBadge.text)
              ),
              h("div", { style: { fontSize: "12px", opacity: 0.82, lineHeight: 1.6, marginBottom: "8px" } },
                "回合结束通知、日志导出等会调用 readSession()。对已经挂在宿主内存里的会话，直接返回已校验并冻结的事件快照，不再整份深拷贝与重放校验；非在线会话仍回退原始实现。"
              ),
              h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(115px, 1fr))", gap: "8px", marginBottom: "10px" } },
                statTile("调用次数", String(fr.calls || 0)),
                statTile("在线命中", String(fr.liveHits || 0)),
                statTile("回退原始", String(fr.fallbacks || 0)),
                statTile("命中平均", avgMs === "—" ? "—" : avgMs + " ms"),
                statTile("上次耗时", fr.liveHits > 0 ? String(fr.lastMs) + " ms" : "—")
              ),
              h("label", { style: { cursor: "pointer", fontSize: "12px" } },
                h("input", {
                  type: "checkbox",
                  checked: cfg.fastSessionReadEnabled !== false,
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", fastSessionReadEnabled: e.target.checked })); }
                }), " 启用在线会话快读（关闭后立即回退原始读取）"
              ),
              fr.legacyUnwrapped
                ? h("div", { style: { marginTop: "6px", fontSize: "11px", opacity: 0.72 } }, "已接管旧版 dsh-fast-session-read 留下的补丁。")
                : null
            ),
            h("div", { style: surfaceCard },
              h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "6px" } },
                h("span", { style: { fontWeight: 600 } }, "聊天行离屏卸载（Client · 视口门控）"),
                h(Pill, { bg: chatWindowBadge.bg, color: chatWindowBadge.color }, chatWindowBadge.text)
              ),
              h("div", { style: { fontSize: "12px", opacity: 0.82, lineHeight: 1.6, marginBottom: "8px" } },
                "当一行聊天内容距离会话滚动视口超过设定边距时，卸载该行的原始渲染组件，只保留同高度占位块；滚回视口时自动重新挂载。被卸载行的本地展开状态会丢失，页内查找也无法命中尚未挂载的离屏行。"
              ),
              h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(115px, 1fr))", gap: "8px", marginBottom: "10px" } },
                statTile("已挂载行", String(hits.active)),
                statTile("已暂停行", String(hits.paused)),
                statTile("已包装渲染器", String(chatWindowState.wraps || 0)),
                statTile("视口边距", chatWindowState.marginPx ? chatWindowState.marginPx + " px" : "—")
              ),
              h("div", { style: { display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", fontSize: "12px" } },
                h("label", { style: { cursor: "pointer" } },
                  h("input", {
                    type: "checkbox",
                    checked: cfg.chatWindowEnabled !== false,
                    onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", chatWindowEnabled: e.target.checked })); }
                  }), " 启用聊天行离屏卸载"
                ),
                h("label", null, "视口边距 (200-5000 px): ",
                  h("input", {
                    type: "number", min: 200, max: 5000, step: 100, value: chatMargin, style: { width: "76px", marginLeft: "4px" },
                    onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", chatWindowMarginPx: Number(e.target.value) || 1200 })); }
                  })
                )
              )
            ),
            h("div", { style: surfaceCard },
              h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "6px" } },
                h("span", { style: { fontWeight: 600 } }, "流窗口瘦身与内容裁剪（SessionEventStream）"),
                h(Pill, { bg: streamBadge.bg, color: streamBadge.color }, streamBadge.text)
              ),
              h("div", { style: { fontSize: "12px", opacity: 0.82, lineHeight: 1.6, marginBottom: "8px" } },
                "在 SessionEventStream.follow / readPage 入口收紧首页消息窗口，并裁剪超大的工具 Schema、工具输出与调用参数，只影响前端显示，不改落盘日志与模型上下文。"
              ),
              h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(115px, 1fr))", gap: "8px", marginBottom: "10px" } },
                statTile("打开次数", String(streamState.opens)),
                statTile("收紧大窗口", String(streamState.clampedRequests)),
                statTile("裁减渲染载荷", Math.round((streamState.toolsCharsDropped + streamState.trimmedChars) / 1024) + " KB"),
                statTile("工具输出截断", String(streamState.resultsTrimmed)),
                statTile("调用参数截断", String(streamState.argsTrimmed))
              ),
              h("div", { style: { display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", fontSize: "12px" } },
                h("label", { style: { cursor: "pointer" } },
                  h("input", {
                    type: "checkbox",
                    checked: !!cfg.streamGuardEnabled,
                    onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", streamGuardEnabled: e.target.checked })); }
                  }), " 启用流瘦身"
                ),
                h("span", { style: { opacity: 0.7 } }, "细项参数见「概览与预设 → 高级参数微调」")
              )
            ),
            h("div", { style: surfaceCard },
              h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "6px" } },
                h("span", { style: { fontWeight: 600 } }, "CSS 离屏跳过渲染（content-visibility）"),
                h(Pill, { bg: cssBadge ? cssBadge.bg : "rgba(128,128,128,0.16)", color: cssBadge ? cssBadge.color : "inherit" },
                  cssBadge ? cssBadge.text : "CSS 离屏已关")
              ),
              h("div", { style: { fontSize: "12px", opacity: 0.82, lineHeight: 1.6, marginBottom: "8px" } },
                "为侧栏会话行、对话轮次与工具步骤折叠块添加 content-visibility: auto，让浏览器跳过视口外元素的布局与绘制（子节点仍留在 DOM 中，与离屏卸载互补）。"
              ),
              h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(115px, 1fr))", gap: "8px", marginBottom: "10px" } },
                statTile("侧栏命中", String(cssNow.sidebar)),
                statTile("对话命中", String(cssNow.chat)),
                statTile("步骤命中", String(cssNow.steps))
              ),
              h("label", { style: { cursor: "pointer", fontSize: "12px" } },
                h("input", {
                  type: "checkbox",
                  checked: !!cfg.cssOffscreenEnabled,
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { preset: "custom", cssOffscreenEnabled: e.target.checked })); }
                }), " 启用 CSS 离屏跳过渲染"
              )
            )
          );
        })() : null,

        // ── TAB 2: Doctor & Snapshots ──
        activeTab === "doctor" ? (function () {
          var rMem = readRendererMemory();
          var hMem = scan && scan.hostMemory ? scan.hostMemory : null;
          var memDiag = diagnoseMemory(rMem, hMem);
          var isDesktop = typeof window !== "undefined" && window.location && window.location.protocol === "dsh-app:";
          var curSr = readSoftReloadState();
          var srFailed = curSr && curSr.status === "failed";
          var srVerified = curSr && curSr.status === "verified";
          return h("div", null,
            // Memory Attribution & Soft UI Reload Card (zero-polling, on-demand + circuit breaker)
            h("div", { style: surfaceCard },
              h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "8px" } },
                h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
                  h("span", { style: { fontWeight: 600 } }, "前后端内存归因（按需读数 · 零轮询）"),
                  h(Pill, { bg: memDiag.bg, color: memDiag.color }, memDiag.badge),
                  srVerified
                    ? h(Pill, { bg: "rgba(16,185,129,0.14)", color: "#10b981" }, "软刷新本机已验证 ✓")
                    : srFailed
                      ? h(Pill, { bg: "rgba(245,158,11,0.16)", color: "#f59e0b" }, "上次软刷新异常 · 不推荐")
                      : isDesktop
                        ? h(Pill, null, "桌面端首次使用需确认")
                        : null
                ),
                h("button", {
                  style: (!srFailed && memDiag.suggestSoftReload) ? btnPrimary : btnBase,
                  onClick: function () { setSrConfirm(srConfirm === "doctor" ? null : "doctor"); }
                }, srFailed ? "重新测试软刷新" : "软刷新前端界面")
              ),
              h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "8px", marginBottom: "8px", fontSize: "12px" } },
                h("div", { style: { padding: "8px 10px", borderRadius: "8px", background: "rgba(128,128,128,0.06)" } },
                  h("div", { style: { opacity: 0.72, fontSize: "11px" } }, "前端界面（Chromium 渲染进程）"),
                  h("div", { style: { fontWeight: 700, fontSize: "14px", marginTop: "2px" } },
                    (rMem.jsHeapUsedMB !== null ? (rMem.jsHeapUsedMB + " MB 堆") : "浏览器未暴露堆读数") + " · " + rMem.domNodes.toLocaleString() + " DOM"
                  )
                ),
                h("div", { style: { padding: "8px 10px", borderRadius: "8px", background: "rgba(128,128,128,0.06)" } },
                  h("div", { style: { opacity: 0.72, fontSize: "11px" } }, "后端宿主（Node 进程）"),
                  h("div", { style: { fontWeight: 700, fontSize: "14px", marginTop: "2px" } },
                    hMem
                      ? (hMem.rssMB + " MB RSS · " + hMem.heapUsedMB + " MB 堆（已运行 " + hMem.uptimeHours + " h）")
                      : "点击下方「重新体检」读取后端内存"
                  )
                )
              ),
              h("div", { style: { fontSize: "12px", padding: "7px 10px", borderRadius: "7px", background: memDiag.bg, color: memDiag.color, lineHeight: 1.5 } },
                memDiag.advice
              ),
              // Before/After relief receipt after a verified soft reload
              srVerified && typeof curSr.beforeDom === "number" && typeof curSr.afterDom === "number"
                ? h("div", { style: { marginTop: "8px", fontSize: "11px", padding: "6px 10px", borderRadius: "7px", background: "rgba(16,185,129,0.08)", color: "#10b981" } },
                    "✓ 上次软刷新实测回执：" +
                    (curSr.beforeHeapMB !== null && curSr.afterHeapMB !== null ? ("前端堆 " + curSr.beforeHeapMB + " MB → " + curSr.afterHeapMB + " MB · ") : "") +
                    "DOM " + curSr.beforeDom.toLocaleString() + " → " + curSr.afterDom.toLocaleString()
                  )
                : null,
              // Circuit breaker warning when a previous soft reload did not settle cleanly
              srFailed
                ? h("div", { style: { marginTop: "8px", fontSize: "12px", padding: "8px 10px", borderRadius: "7px", background: "rgba(245,158,11,0.12)", border: "1px solid rgba(245,158,11,0.35)", lineHeight: 1.55 } },
                    h("b", { style: { color: "#f59e0b" } }, "⚠️ 检测到上次软刷新未正常完成（不建议在当前插件组合下使用）"),
                    h("div", { style: { marginTop: "3px", opacity: 0.9 } },
                      "这通常是您安装的其他第三方插件不支持桌面端前端重载导致的（您的数据、会话和插件不会受损）。建议改用「等当前任务结束后正常重启 DSH」；若后续调整过插件列表，可点右上角「重新测试软刷新」。"
                    )
                  )
                : null,
              // Clear, reassuring 2-step confirmation panel before triggering reload
              srConfirm === "doctor" ? renderSoftReloadConfirmBox(isDesktop, srVerified) : null,
              // Read-only heavy bundles & SQLite session store attribution (DSH 0.3.x)
              scan && scan.environment
                ? h("div", { style: { marginTop: "10px", paddingTop: "10px", borderTop: "1px solid rgba(128,128,128,0.14)", fontSize: "12px" } },
                    h("div", { style: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginBottom: "6px" } },
                      h("span", { style: { fontWeight: 600 } }, "扩展开销与存储模式盘点（只读）"),
                      h(Pill, null, "已启用 " + (scan.environment.totalBundles || 0) + " 个扩展"),
                      scan.environment.heavyBundles && scan.environment.heavyBundles.length > 0
                        ? h(Pill, { bg: "rgba(245,158,11,0.15)", color: "#f59e0b" }, "含 " + scan.environment.heavyBundles.length + " 个高开销扩展")
                        : h(Pill, { bg: "rgba(16,185,129,0.14)", color: "#10b981" }, "扩展组合轻量"),
                      scan.environment.sqliteSessionStoreDetected
                        ? h(Pill, { bg: "rgba(59,130,246,0.15)", color: "#3b82f6" }, "SQLite 会话存储")
                        : h(Pill, null, "JSONL 会话存储")
                    ),
                    scan.environment.heavyBundles && scan.environment.heavyBundles.length > 0
                      ? h("div", { style: { display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: scan.environment.sqliteSessionStoreDetected ? "6px" : "0" } },
                          scan.environment.heavyBundles.map(function (hb) {
                            return h("span", {
                              key: hb.id,
                              title: hb.id + " · " + hb.reason,
                              style: { fontSize: "11px", padding: "3px 8px", borderRadius: "6px", background: "rgba(128,128,128,0.08)", border: "1px solid rgba(128,128,128,0.18)" }
                            }, hb.label + "（" + hb.reason + "）");
                          })
                        )
                      : null,
                    scan.environment.sqliteSessionStoreDetected
                      ? h("div", { style: { fontSize: "11px", padding: "6px 9px", borderRadius: "6px", background: "rgba(59,130,246,0.1)", color: "#3b82f6", lineHeight: 1.5 } },
                          "ℹ 检测到 DSH 0.3.x SQLite 会话存储（" + (scan.environment.sqliteSignals || []).join(", ") + "）。SQLite 模式自带闲置会话归档与按需压缩，建议优先使用官方归档。"
                        )
                      : null
                  )
                : null
            ),

            h("div", { style: surfaceCard },
            h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "10px" } },
              h("span", { style: { fontWeight: 600 } }, "存储与会话按需体检（只读）"),
              h("div", { style: { display: "flex", gap: "6px" } },
                scan ? h("button", { style: btnBase, onClick: doCopySummaryForAI }, "复制客观摘要（给 AI）") : null,
                h("button", { style: btnPrimary, disabled: scanning, onClick: function () { doScan(false); } }, scanning ? "扫描中…" : "重新体检")
              )
            ),
            scan ? h("div", { style: { fontSize: "12px" } },
              h("div", { style: { marginBottom: "8px" } },
                "活跃会话：", h("b", null, scan.sessions.totalCount), " 个（", scan.sessions.totalMB, " MB）｜30天前：",
                h("b", null, scan.sessions.buckets.olderThan30d.count), " 个（", scan.sessions.buckets.olderThan30d.mb, " MB）｜近7天：",
                h("b", null, scan.sessions.buckets.recent7d.count), " 个"
              ),
              recommendations.length > 0
                ? h("div", { style: { padding: "9px 11px", borderRadius: "8px", background: "rgba(37,99,235,0.06)", border: "1px solid rgba(37,99,235,0.18)", marginBottom: "10px", display: "flex", flexDirection: "column", gap: "7px" } },
                    h("div", { style: { fontWeight: 600, fontSize: "12px" } }, "按需参考建议（区分本插件功能与只读观测）"),
                    recommendations.map(function (rec) {
                      return h("div", { key: rec.id, style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" } },
                        h("div", { style: { flex: 1 } },
                          h(Pill, { bg: rec.scope === "本插件功能" ? "rgba(37,99,235,0.14)" : "rgba(128,128,128,0.16)", color: rec.scope === "本插件功能" ? "#2563eb" : "inherit" }, rec.scope),
                          h("span", { style: { marginLeft: "6px" } }, rec.text)
                        ),
                        rec.actionLabel ? h("button", { style: Object.assign({}, btnBase, { padding: "3px 9px", fontSize: "11px", flexShrink: 0 }), onClick: rec.onAction }, rec.actionLabel) : null
                      );
                    })
                  )
                : h("div", { style: { padding: "8px 10px", borderRadius: "7px", background: "rgba(16,185,129,0.1)", color: "#10b981", marginBottom: "10px" } }, "✓ 当前状态健康，无需额外清理或调参。"),

              h("div", { style: { fontWeight: 600, marginBottom: "6px" } }, "插件存储占用 Top 目录（只读观测，请勿直接删除）："),
              h("div", { style: { display: "flex", flexDirection: "column", gap: "6px", marginBottom: "10px" } },
                scan.storages.dirs.slice(0, 8).map(function (d) {
                  var pct = Math.max(4, Math.round((d.files / maxStorageFiles) * 100));
                  var barColor = d.severity === "critical" ? "#ef4444" : d.severity === "warn" ? "#f59e0b" : "#3b82f6";
                  return h("div", { key: d.name, style: { padding: "6px 8px", borderRadius: "6px", background: "rgba(128,128,128,0.05)" } },
                    h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", marginBottom: "4px" } },
                      h("span", { style: { fontFamily: "monospace", fontWeight: 600 } }, d.name),
                      h("div", { style: { display: "flex", alignItems: "center", gap: "6px" } },
                        h("span", { style: { fontSize: "11px", opacity: 0.8 } }, d.files.toLocaleString() + " 文件 · " + d.mb + " MB"),
                        h(Pill, {
                          bg: d.severity === "critical" ? "rgba(239,68,68,0.15)" : d.severity === "warn" ? "rgba(245,158,11,0.15)" : "rgba(16,185,129,0.14)",
                          color: d.severity === "critical" ? "#ef4444" : d.severity === "warn" ? "#f59e0b" : "#10b981"
                        }, d.severity === "critical" ? "膨胀" : d.severity === "warn" ? "偏高" : "正常"),
                        h("button", { style: Object.assign({}, btnBase, { padding: "2px 8px", fontSize: "11px" }), onClick: function () { doOpenFolder(d.relPath || ("storages/" + d.name)); } }, "打开目录")
                      )
                    ),
                    h("div", { style: { height: "5px", borderRadius: "3px", background: "rgba(128,128,128,0.15)", overflow: "hidden" } },
                      h("div", { style: { width: pct + "%", height: "100%", background: barColor } })
                    )
                  );
                })
              ),

              scan.heavyAssets && scan.heavyAssets.length > 0 ? h("div", null,
                h("div", { style: { fontWeight: 600, marginBottom: "6px" } }, "大体积附件 / 历史备份目录（只读）："),
                scan.heavyAssets.map(function (a) {
                  return h("div", { key: a.name, style: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 6px", borderBottom: "1px solid rgba(128,128,128,0.12)" } },
                    h("span", { style: { fontFamily: "monospace" } }, a.name + " · " + a.files.toLocaleString() + " 文件 · " + a.mb + " MB"),
                    h("button", { style: Object.assign({}, btnBase, { padding: "2px 8px", fontSize: "11px" }), onClick: function () { doOpenFolder(a.relPath || a.name); } }, "打开目录")
                  );
                })
              ) : null
            ) : h("div", { style: { opacity: 0.72, fontSize: "12px" } }, "点击右上角「立即体检」扫描 sessions/、storages/ 与大体积附件（平时零后台占用）。")
          ),

          // Before/After Plugin Snapshots with Delta Pills
          h("div", { style: surfaceCard },
            h("div", { style: { fontWeight: 600, marginBottom: "8px" } }, "插件前后性能对比快照"),
            h("div", { style: { display: "flex", gap: "6px", alignItems: "center", marginBottom: "10px" } },
              h("input", {
                type: "text",
                placeholder: "快照备注（如：安装 XX 插件前 / 冷归档后）",
                value: snapLabel,
                style: { flex: 1, padding: "5px 9px", fontSize: "12px", borderRadius: "6px", border: "1px solid rgba(128,128,128,0.3)", background: "transparent", color: "inherit" },
                onChange: function (e) { setSnapLabel(e.target.value); }
              }),
              h("button", { style: btnPrimary, onClick: doTakeSnapshot }, "拍快照"),
              cfg.snapshots && cfg.snapshots.length > 0
                ? h("button", { style: btnBase, onClick: doClearSnapshots }, "清空")
                : null
            ),
            cfg.snapshots && cfg.snapshots.length > 0 ? h("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } },
              cfg.snapshots.map(function (s, idx) {
                var prev = idx > 0 ? cfg.snapshots[idx - 1] : null;
                return h("div", { key: s.at + idx, style: { padding: "7px 10px", borderRadius: "7px", background: "rgba(128,128,128,0.05)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px" } },
                  h("div", null,
                    h("b", null, s.label),
                    h("span", { style: { marginLeft: "8px", fontSize: "11px", opacity: 0.65 } }, formatLocalTime(s.at))
                  ),
                  h("div", { style: { display: "flex", gap: "5px", flexWrap: "wrap" } },
                    h(DeltaPill, { prefix: "DOM", cur: s.domNodes, prev: prev && prev.domNodes }),
                    h(DeltaPill, { prefix: "会话", cur: s.sessionsCount, prev: prev && prev.sessionsCount }),
                    h(DeltaPill, { prefix: "存储文件", cur: s.storageFiles, prev: prev && prev.storageFiles })
                  )
                );
              })
            ) : h("div", { style: { opacity: 0.72, fontSize: "12px" } }, "在增删第三方插件前后各拍一张快照，自动用红/绿徽章标出 DOM 与存储增量。")
          )
        );
        })() : null,

        // ── TAB 3: Reversible Cold Archive ──
        activeTab === "archive" ? (function () {
          var previewList = preview && Array.isArray(preview.previewSample) ? preview.previewSample : [];
          var allPreviewItems = preview && Array.isArray(preview.items) ? preview.items : [];
          var checkedItems = getCheckedArchiveItems();
          var checkedMB = +(checkedItems.reduce(function (s, x) { return s + (Number(x.bytes) || 0); }, 0) / 1048576).toFixed(1);

          // Group visible preview items by workspace for clear multi-workspace selection
          var wsGroups = [];
          var wsMap = Object.create(null);
          for (var gi = 0; gi < previewList.length; gi++) {
            var item = previewList[gi];
            var wsKey = item.workspace || "_unknown";
            if (!wsMap[wsKey]) {
              wsMap[wsKey] = {
                workspace: wsKey,
                label: item.workspaceLabel || wsKey,
                items: []
              };
              wsGroups.push(wsMap[wsKey]);
            }
            wsMap[wsKey].items.push(item);
          }

          function toggleItemKey(k) {
            setSelectedKeys(function (prev) {
              var next = Object.assign({}, prev);
              if (next[k]) delete next[k];
              else next[k] = true;
              return next;
            });
          }

          function toggleGroup(workspaceKey, shouldSelect) {
            setSelectedKeys(function (prev) {
              var next = Object.assign({}, prev);
              for (var i = 0; i < allPreviewItems.length; i++) {
                var cur = allPreviewItems[i];
                if ((cur.workspace || "_unknown") !== workspaceKey) continue;
                var k = previewItemKey(cur);
                if (shouldSelect) next[k] = true;
                else delete next[k];
              }
              return next;
            });
          }

          function selectBatchMode(mode) {
            var next = {};
            if (mode === "all") {
              for (var i = 0; i < allPreviewItems.length; i++) next[previewItemKey(allPreviewItems[i])] = true;
            } else if (mode === "main") {
              for (var j = 0; j < allPreviewItems.length; j++) {
                if (!allPreviewItems[j].isSubagent) next[previewItemKey(allPreviewItems[j])] = true;
              }
            }
            setSelectedKeys(next);
          }

          return h("div", null,
          h("div", { style: surfaceCard },
            h("div", { style: { fontWeight: 600, marginBottom: "8px" } }, "安全冷归档（按工作区分组 · 支持单条勾选 · 只移不删）"),
            h("div", { style: { display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", fontSize: "12px" } },
              h("label", null, "早于(天): ",
                h("input", {
                  type: "number", min: 0, max: 3650, value: cfg.archiveMinAgeDays, style: { width: "64px" },
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { archiveMinAgeDays: Number(e.target.value) || 0 })); }
                })
              ),
              h("label", null, "最小体积(MB): ",
                h("input", {
                  type: "number", min: 0, max: 500, value: cfg.archiveMinSizeMB, style: { width: "64px" },
                  onChange: function (e) { persistConfig(Object.assign({}, cfg, { archiveMinSizeMB: Number(e.target.value) || 0 })); }
                })
              ),
              h("label", { style: { cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px" } },
                h("input", {
                  type: "checkbox",
                  checked: includeSubagents,
                  onChange: function (e) {
                    var nextVal = e.target.checked;
                    setIncludeSubagents(nextVal);
                    if (preview) doPreviewArchive(nextVal);
                  }
                }),
                "包含子代理会话"
              ),
              h("button", { style: btnBase, onClick: function () { doPreviewArchive(); } }, "预览归档清单"),
              preview && checkedItems.length > 0
                ? h("button", { style: btnPrimary, disabled: archiving, onClick: doRunArchive }, archiving ? "归档中…" : ("确认归档已选 " + checkedItems.length + " 个 (" + checkedMB + " MB)"))
                : null
            ),
            preview ? h("div", { style: { marginTop: "10px" } },
              h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px", marginBottom: "6px", fontSize: "11px" } },
                h("span", { style: { opacity: 0.78 } },
                  "已选 " + checkedItems.length + " / 共 " + preview.selectedCount + " 条（列表展示前 " + previewList.length + " 条）" +
                  (preview.skipped && preview.skipped.subagent > 0 ? (" · 已隐藏 " + preview.skipped.subagent + " 个子代理") : "") +
                  (preview.skipped && preview.skipped.active > 0 ? (" · 已保护 " + preview.skipped.active + " 个活跃会话") : "")
                ),
                previewList.length > 0 ? h("div", { style: { display: "flex", gap: "4px" } },
                  h("button", { style: Object.assign({}, btnBase, { padding: "2px 7px", fontSize: "11px" }), onClick: function () { selectBatchMode("all"); } }, "全选"),
                  includeSubagents ? h("button", { style: Object.assign({}, btnBase, { padding: "2px 7px", fontSize: "11px" }), onClick: function () { selectBatchMode("main"); } }, "仅选主会话") : null,
                  h("button", { style: Object.assign({}, btnBase, { padding: "2px 7px", fontSize: "11px" }), onClick: function () { selectBatchMode("none"); } }, "取消全选")
                ) : null
              ),
              wsGroups.length > 0 ? h("div", { style: { maxHeight: "260px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px" } },
                wsGroups.map(function (grp) {
                  var grpCheckedCount = grp.items.filter(function (x) { return !!selectedKeys[previewItemKey(x)]; }).length;
                  var grpAllChecked = grpCheckedCount === grp.items.length && grp.items.length > 0;
                  return h("div", { key: grp.workspace, style: { border: "1px solid rgba(128,128,128,0.18)", borderRadius: "7px", padding: "6px 8px" } },
                    h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", marginBottom: "5px", fontSize: "11px" } },
                      h("label", { style: { display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                        h("input", {
                          type: "checkbox",
                          checked: grpAllChecked,
                          onChange: function (e) { toggleGroup(grp.workspace, e.target.checked); }
                        }),
                        h("span", { title: grp.workspace }, grp.label)
                      ),
                      h("span", { style: { opacity: 0.65, flexShrink: 0 } }, grpCheckedCount + "/" + grp.items.length)
                    ),
                    h("div", { style: { display: "flex", flexDirection: "column", gap: "3px" } },
                      grp.items.map(function (it) {
                        var k = previewItemKey(it);
                        var isChecked = !!selectedKeys[k];
                        return h("label", {
                          key: k,
                          style: {
                            padding: "4px 6px",
                            borderRadius: "5px",
                            background: isChecked ? "rgba(37,99,235,0.08)" : "rgba(128,128,128,0.04)",
                            fontSize: "12px",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "8px",
                            cursor: "pointer"
                          }
                        },
                          h("span", { style: { display: "inline-flex", alignItems: "center", gap: "6px", overflow: "hidden", minWidth: 0 } },
                            h("input", {
                              type: "checkbox",
                              checked: isChecked,
                              onChange: function () { toggleItemKey(k); }
                            }),
                            it.isSubagent ? h(Pill, { bg: "rgba(139,92,246,0.16)", color: "#8b5cf6" }, "子代理") : null,
                            h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: it.title ? 600 : 400 } },
                              it.title || ("未命名会话 (" + it.sessionId.slice(0, 14) + "…)")
                            )
                          ),
                          h("span", { style: { fontFamily: "monospace", fontSize: "11px", opacity: 0.72, flexShrink: 0 } }, it.ageDays + "天前 · " + it.mb + " MB")
                        );
                      })
                    )
                  );
                })
              ) : h("div", { style: { fontSize: "12px", opacity: 0.72 } }, "当前条件下暂无可归档会话。")
            ) : null
          ),
          h("div", { style: surfaceCard },
            h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "8px" } },
              h("span", { style: { fontWeight: 600 } }, "已归档会话离线检索与一键还原"),
              h("button", { style: Object.assign({}, btnBase, { padding: "3px 9px", fontSize: "11px" }), onClick: doSyncGhostCache }, "归位侧栏幽灵缓存")
            ),
            h("div", { style: { display: "flex", gap: "6px", alignItems: "center", marginBottom: "10px" } },
              h("input", {
                type: "text",
                placeholder: "搜索已归档会话标题 / ID / 工作区…",
                value: archQ,
                style: { flex: 1, padding: "5px 9px", fontSize: "12px", borderRadius: "6px", border: "1px solid rgba(128,128,128,0.3)", background: "transparent", color: "inherit" },
                onChange: function (e) { setArchQ(e.target.value); },
                onKeyDown: function (e) { if (e.key === "Enter") loadArchiveList(archQ); }
              }),
              h("button", { style: btnPrimary, onClick: function () { loadArchiveList(archQ); } }, "搜索 / 刷新")
            ),
            archList ? h("div", null,
              h("div", { style: { fontSize: "12px", opacity: 0.72, marginBottom: "6px" } },
                "归档库共 " + archList.totalCount + " 个，当前匹配 " + archList.matchedCount + " 个（" + archList.totalMB + " MB）"
              ),
              h("div", { style: { maxHeight: "260px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "4px" } },
                archList.entries.slice(0, 50).map(function (ent) {
                  return h("div", {
                    key: ent.workspace + "/" + ent.sessionId,
                    style: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 8px", borderRadius: "6px", background: "rgba(128,128,128,0.04)" }
                  },
                    h("div", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginRight: "10px" } },
                      h("div", { style: { fontWeight: 600, fontSize: "12px", overflow: "hidden", textOverflow: "ellipsis" } }, ent.title || "未命名会话"),
                      h("div", { style: { fontFamily: "monospace", fontSize: "11px", opacity: 0.65 } },
                        (ent.originalMtimeMs ? formatLocalDate(ent.originalMtimeMs) + " · " : "") +
                        ent.mb + " MB · " + ent.sessionId
                      )
                    ),
                    h("button", { style: Object.assign({}, btnBase, { padding: "3px 10px", fontSize: "11px", flexShrink: 0 }), onClick: function () { doRestoreOne(ent); } }, "还原")
                  );
                })
              )
            ) : h("div", { style: { opacity: 0.7, fontSize: "12px" } }, "点击「搜索 / 刷新」查看冷归档库。")
          )
        );
        })() : null
      );
    }

    var activeHostCtx = null;

    function refreshHostSessionsList() {
      try {
        if (!activeHostCtx || typeof activeHostCtx.get !== "function") {
          return Promise.resolve(false);
        }
        var sessionsSvc = activeHostCtx.get("sessions", false);
        if (!sessionsSvc || typeof sessionsSvc.refresh !== "function") {
          return Promise.resolve(false);
        }
        return Promise.resolve(sessionsSvc.refresh())
          .then(function () { return true; })
          .catch(function () { return false; });
      } catch {
        return Promise.resolve(false);
      }
    }

    /** Render the settings cockpit only on this bundle's Plugins detail page. */
    function PluginSettingsEntry(props) {
      var subject = props && props.subject;
      if (!subject || subject.kind !== "bundle" || !subject.pkg || subject.pkg.name !== PACKAGE_NAME) {
        return null;
      }
      return h(SettingsPanel, props);
    }

    function registerPluginSettings(ctx) {
      try {
        var slots = ctx.get("slots", false);
        if (!slots || typeof slots.inject !== "function" || typeof slots.register !== "function") {
          return null;
        }
        var dispose = null;
        slots.inject("plugins.bundle.settings", function () {
          try {
            var d = slots.register({
              name: "plugins.bundle.settings",
              id: PLUGIN_NAME,
              order: 65
            }, PluginSettingsEntry);
            if (typeof d === "function") dispose = d;
          } catch {}
        });
        return function () {
          try { if (typeof dispose === "function") dispose(); } catch {}
        };
      } catch {
        return null;
      }
    }

    function apply(ctx) {
      var disposeSection = null;
      try {
        activeHostCtx = ctx;
        var slots = null;
        try {
          if (typeof ctx.get === "function") slots = ctx.get("slots", false);
        } catch {}
        if (!slots) {
          try { slots = ctx.slots; } catch {}
        }
        chatWindowRuntime.slots = slots || null;
        installStreamGuard();
        applyCssOptimization(runtimeConfig);
        syncChatWindowFeature();
        disposeSection = registerPluginSettings(ctx);
      } catch (err) {
        try { console.error("[dsh-light-guard] apply failed:", err); } catch {}
      }
      return function () {
        activeHostCtx = null;
        chatWindowRuntime.slots = null;
        try { stopChatWindow(); } catch {}
        try { uninstallStreamGuard(); } catch {}
        try {
          var styleEl = typeof document !== "undefined" ? document.getElementById(STYLE_ELEMENT_ID) : null;
          if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
        } catch {}
        try { if (typeof disposeSection === "function") disposeSection(); } catch {}
      };
    }

    exports.name = PLUGIN_NAME;
    exports.inject = ["slots"];
    exports.apply = apply;
    return module.exports;
  }
});
} catch (err) {
  if (!/duplicate factory registration/i.test(String(err && err.message || err))) {
    if (typeof queueMicrotask === "function") queueMicrotask(function () { throw err; });
    else setTimeout(function () { throw err; }, 0);
  }
}
