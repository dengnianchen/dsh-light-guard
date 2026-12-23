import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { apply, registerRoutes } from "../lib/index.js";
import { createFastReadStats, installLiveSessionRead } from "../lib/session-read.js";

const CORDIS_ORIGINAL = Symbol.for("cordis.original");
const LEGACY_STATE = Symbol.for("dsh-fast-session-read.state.v2");

function makeService() {
  const proto = {
    async readSession(id) {
      protoCalls.count += 1;
      return { session: { id }, inheritedEventCount: 0, events: [{ type: "original", id }] };
    }
  };
  const protoCalls = { count: 0 };
  const service = Object.create(proto);
  return { proto, protoCalls, service };
}

function viewOf(service) {
  return {
    [CORDIS_ORIGINAL]: service,
    readSession(...args) {
      return service.readSession(...args);
    }
  };
}

test("session-read: live sessions use frozen events + cloned header; cold sessions defer", async () => {
  const { service, proto, protoCalls } = makeService();
  const events = Object.freeze([Object.freeze({ type: "a" }), Object.freeze({ type: "b" })]);
  const live = {
    header: { id: "live-1", title: "在线会话" },
    inheritedEventCount: 2,
    async readEvents() { return events; }
  };
  const sessions = { get(id) { return id === "live-1" ? live : undefined; } };
  const stats = createFastReadStats();
  let enabled = true;
  const dispose = installLiveSessionRead(viewOf(service), sessions, {
    stats,
    isEnabled: () => enabled,
    log: () => {}
  });

  assert.equal(stats.installed, true);
  assert.equal(Object.hasOwn(service, "readSession"), true, "patch must be installed on the real service object");

  const liveResult = await service.readSession("live-1");
  assert.equal(stats.calls, 1);
  assert.equal(stats.liveHits, 1);
  assert.equal(stats.fallbacks, 0);
  assert.notEqual(liveResult.events, events, "events array is a shallow copy");
  assert.equal(liveResult.events.length, 2);
  assert.equal(liveResult.events[0], events[0], "event objects stay frozen and are not cloned");
  assert.deepEqual(liveResult.session, live.header);
  assert.notEqual(liveResult.session, live.header, "header must be cloned");
  assert.equal(liveResult.inheritedEventCount, 2);
  assert.equal(protoCalls.count, 0);

  const coldResult = await service.readSession("cold-1");
  assert.equal(stats.calls, 2);
  assert.equal(stats.liveHits, 1);
  assert.equal(stats.fallbacks, 1);
  assert.equal(protoCalls.count, 1);
  assert.equal(coldResult.events[0].type, "original");

  // Runtime switch off: delegate without reading live events.
  enabled = false;
  const offResult = await service.readSession("live-1");
  assert.equal(protoCalls.count, 2);
  assert.equal(stats.calls, 2, "disabled fast path does not count as a fast-read attempt");
  assert.equal(offResult.events[0].type, "original");

  // Dispose restores the prototype method.
  dispose();
  assert.equal(Object.hasOwn(service, "readSession"), false);
  assert.equal(service.readSession, proto.readSession);
  assert.equal(stats.installed, false);
});

test("session-read: failed live read falls back to the original reader", async () => {
  const { service, protoCalls } = makeService();
  const sessions = {
    get(id) {
      if (id !== "broken") return undefined;
      return {
        header: { id },
        async readEvents() { throw new Error("disposed"); }
      };
    }
  };
  const stats = createFastReadStats();
  const dispose = installLiveSessionRead(viewOf(service), sessions, { stats });
  const res = await service.readSession("broken");
  assert.equal(res.events[0].type, "original");
  assert.equal(protoCalls.count, 1);
  assert.equal(stats.fallbacks, 1);
  assert.equal(stats.liveHits, 0);
  dispose();
});

test("session-read: unwraps a legacy dsh-fast-session-read patch cleanly", async () => {
  const { service, proto } = makeService();
  const legacyPatched = async function legacyPatched() {
    return { session: { id: "legacy" }, events: [] };
  };
  service.readSession = legacyPatched;
  service[LEGACY_STATE] = { original: proto.readSession, patched: legacyPatched };
  const sessions = { get() { return undefined; } };
  const stats = createFastReadStats();
  const dispose = installLiveSessionRead(viewOf(service), sessions, { stats });
  assert.equal(stats.legacyUnwrapped, true);
  assert.equal(service[LEGACY_STATE], undefined);
  assert.notEqual(service.readSession, legacyPatched);
  const res = await service.readSession("cold");
  assert.equal(res.events[0].type, "original", "legacy wrapper is replaced by our patch over the real original");
  dispose();
  assert.equal(Object.hasOwn(service, "readSession"), false);
  assert.equal(service.readSession, proto.readSession);
});

test("host routes: config GET exposes fastRead stats and config save updates the hook", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "dsh-lg-fastread-"));
  try {
    const routes = new Map();
    const fakeConn = {
      fetch: {
        register(def) {
          routes.set(def.path, def);
          return () => routes.delete(def.path);
        }
      }
    };
    const savedValues = [];
    const stats = { installed: true, enabled: true, calls: 3, liveHits: 2, fallbacks: 1, totalMs: 4.5, lastMs: 1.2, legacyUnwrapped: false };
    const dispose = registerRoutes(
      fakeConn,
      () => home,
      () => undefined,
      () => {},
      {
        getFastReadStats: () => ({ ...stats }),
        onConfigSaved: (value) => savedValues.push(value)
      }
    );
    assert.equal(routes.size, 10);

    const configRoute = routes.get("/api/dsh-light-guard/config");
    const getRes = await configRoute.fetch(new Request("http://127.0.0.1/api/dsh-light-guard/config"));
    const getJson = await getRes.json();
    assert.equal(getJson.ok, true);
    assert.equal(getJson.fastRead.installed, true);
    assert.equal(getJson.fastRead.liveHits, 2);
    assert.equal(getJson.value.chatWindowEnabled, true);
    assert.equal(getJson.value.fastSessionReadEnabled, true);
    assert.equal(getJson.value.chatWindowMarginPx, 1200);

    const putRes = await configRoute.fetch(new Request("http://127.0.0.1/api/dsh-light-guard/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ value: { fastSessionReadEnabled: false, chatWindowEnabled: false, chatWindowMarginPx: 640 } })
    }));
    const putJson = await putRes.json();
    assert.equal(putJson.ok, true);
    assert.equal(putJson.value.fastSessionReadEnabled, false);
    assert.equal(putJson.value.chatWindowEnabled, false);
    assert.equal(putJson.value.chatWindowMarginPx, 640);
    assert.equal(savedValues.length, 1);
    assert.equal(savedValues[0].fastSessionReadEnabled, false);

    dispose();
    assert.equal(routes.size, 0);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("apply(ctx): installs the live-session fast path on injected services and disposes it", async () => {
  const routes = new Map();
  const fakeConn = {
    fetch: {
      register(def) {
        routes.set(def.path, def);
        return () => routes.delete(def.path);
      }
    }
  };
  const { service, proto } = makeService();
  const sessions = { get() { return undefined; } };
  const disposers = [];
  const ctx = {
    get(name) {
      if (name === "logger") return { warn() {}, info() {} };
      return undefined;
    },
    inject(deps, cb) {
      if (deps.includes("connection")) {
        cb({ connection: fakeConn });
      } else if (deps.includes("sessionQuery")) {
        const d = cb({ sessionQuery: viewOf(service), sessions });
        if (typeof d === "function") disposers.push(d);
      }
    }
  };

  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = path.join(os.tmpdir(), "dsh-light-guard-no-home");
  try {
    assert.doesNotThrow(() => apply(ctx));
    assert.equal(routes.size, 10);
    assert.equal(Object.hasOwn(service, "readSession"), true, "fast read patch installed");

    const res = await service.readSession("cold");
    assert.equal(res.events[0].type, "original");

    for (const dispose of disposers) dispose();
    assert.equal(Object.hasOwn(service, "readSession"), false, "disposer restores the original readSession");
    assert.equal(service.readSession, proto.readSession);
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
  }
});
