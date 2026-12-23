/**
 * Live-session fast reads (merged from dsh-fast-session-read).
 *
 * `sessionQuery.readSession(id)` is the defensive full read: it clones the
 * header, clones every event and replays the whole log through validation.
 * For Sessions that are already attached to `ctx.sessions` this is pure
 * overhead: appends were validated when accepted and their events are already
 * deeply frozen. On a long Session this path is called at every turn end by
 * completion-notification caption lookup and by log export, where it can stall
 * the Host for seconds.
 *
 * This module wraps `sessionQuery.readSession` for live Sessions only:
 * - live: return a shallow copy of the frozen events and a cloned header;
 * - not live: defer to the original implementation unchanged.
 *
 * The real service object is reached through Cordis's `cordis.original`
 * symbol; Cordis exposes a per-access proxy whose methods are bound proxies, so
 * identity checks against the visible method would never match. The wrapper is
 * installed on that real object and removed when the plugin unloads.
 */

const CORDIS_ORIGINAL = Symbol.for("cordis.original")
const LEGACY_STATE = Symbol.for("dsh-fast-session-read.state.v2")
const LEGACY_PATCH_MARK = Symbol.for("dsh-fast-session-read.live-patch.v1")
const STATE = Symbol.for("dsh-light-guard.live-session-read.v1")

export function createFastReadStats() {
  return {
    installed: false,
    legacyUnwrapped: false,
    calls: 0,
    liveHits: 0,
    fallbacks: 0,
    totalMs: 0,
    lastMs: 0
  };
}

function now() {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function roundMs(value) {
  return Math.round(value * 100) / 100;
}

/** @param {object} value a Cordis service view */
function realService(value) {
  try {
    const target = value[CORDIS_ORIGINAL];
    if (target !== null && typeof target === "object") return target;
  } catch {
    // a plain object (unit tests, other service shapes) has no such symbol
  }
  return value;
}

/**
 * Install the live-session readSession fast path.
 *
 * @param {object} query `sessionQuery` service (or a Cordis view of it).
 * @param {object} sessions `sessions` service.
 * @param {object} [options]
 * @param {() => boolean} [options.isEnabled] runtime switch (defaults to true).
 * @param {object} [options.stats] stats object from `createFastReadStats()`.
 * @param {(message: string) => void} [options.log] optional diagnostic logger.
 * @returns {() => void} disposer that restores the original method.
 */
export function installLiveSessionRead(query, sessions, options = {}) {
  if (
    query === null || query === undefined ||
    sessions === null || sessions === undefined ||
    typeof query.readSession !== "function" ||
    typeof sessions.get !== "function"
  ) {
    return () => {};
  }

  const service = realService(query);
  const isEnabled = typeof options.isEnabled === "function" ? options.isEnabled : () => true;
  const stats = options.stats && typeof options.stats === "object" ? options.stats : createFastReadStats();
  const log = typeof options.log === "function" ? options.log : () => {};

  // A previous build of dsh-fast-session-read patched the visible proxy and
  // could not clean up. Remove its own wrapper to recover the prototype method.
  if (service[LEGACY_PATCH_MARK] === true) {
    try { delete service.readSession; } catch {}
    try { delete service[LEGACY_PATCH_MARK]; } catch {}
  }

  // A previous build (dsh-fast-session-read) patched the same method. Unwrap
  // its wrapper first so we do not stack two fast paths, and so disposal can
  // recover the real prototype method.
  let original = service.readSession;
  const legacy = service[LEGACY_STATE];
  if (
    legacy !== null && typeof legacy === "object" &&
    typeof legacy.original === "function" &&
    service.readSession === legacy.patched
  ) {
    original = legacy.original;
    stats.legacyUnwrapped = true;
    try { delete service[LEGACY_STATE]; } catch {}
    try { delete service[LEGACY_PATCH_MARK]; } catch {}
  }

  // Another instance of this fork already owns the patch: do not stack.
  const existing = service[STATE];
  if (existing !== undefined && existing !== null && service.readSession === existing.patched) {
    stats.installed = true;
    if (existing.stats !== stats) {
      stats.calls = existing.stats.calls || 0;
      stats.liveHits = existing.stats.liveHits || 0;
      stats.fallbacks = existing.stats.fallbacks || 0;
      stats.totalMs = existing.stats.totalMs || 0;
      stats.lastMs = existing.stats.lastMs || 0;
    }
    return () => {};
  }

  const fastReadSession = async function fastReadSession(sessionId) {
    if (!isEnabled()) return original.call(service, sessionId);
    stats.calls += 1;

    let live;
    try {
      live = sessions.get(sessionId);
    } catch {
      live = undefined;
    }
    if (live === undefined || live === null || typeof live.readEvents !== "function") {
      stats.fallbacks += 1;
      return original.call(service, sessionId);
    }

    try {
      const startedAt = now();
      // Live events are deeply frozen and append-validated. readEvents()
      // returns the current immutable cut without cloning every event.
      const events = await live.readEvents();
      const elapsed = now() - startedAt;
      stats.liveHits += 1;
      stats.lastMs = roundMs(elapsed);
      stats.totalMs = roundMs(stats.totalMs + elapsed);
      return {
        session: structuredClone(live.header),
        inheritedEventCount: live.inheritedEventCount,
        // SessionLogSnapshot types events as a mutable array; keep that
        // contract with a cheap shallow copy while event objects stay frozen.
        events: [...events]
      };
    } catch {
      // A failed live read (for example a session being disposed) falls back
      // to the original reader so callers keep observing the same errors.
      stats.fallbacks += 1;
      return original.call(service, sessionId);
    }
  };

  service.readSession = fastReadSession;
  try {
    Object.defineProperty(service, STATE, {
      value: { original, patched: fastReadSession, stats },
      configurable: true,
      enumerable: false,
      writable: true
    });
  } catch {
    // The marker is only for idempotence and cleanup; the patch still works.
  }
  stats.installed = true;
  log("[light-guard] installed: live-session readSession fast path is active");

  return () => {
    const state = service[STATE];
    if (state !== undefined && state !== null && service.readSession === state.patched) {
      const proto = Object.getPrototypeOf(service);
      const wantsPrototype = original === proto?.readSession && Object.hasOwn(service, "readSession");
      if (wantsPrototype) delete service.readSession;
      else service.readSession = original;
    }
    try { delete service[STATE]; } catch {}
    stats.installed = false;
  };
}
