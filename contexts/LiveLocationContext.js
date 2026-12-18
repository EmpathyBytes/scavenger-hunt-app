import React, { createContext, useContext, useEffect, useRef } from "react";
import { AppState } from "react-native";
import * as Location from "expo-location";

// Readings older than this are treated as out of date and ignored.
export const MAX_FIX_AGE_MS = 10000;

// A reading at least this accurate (in meters) is used straight away.
export const GOOD_ACCURACY_M = 15;

// If no reading is that accurate yet, wait up to this long for one, then use
// the most accurate recent reading instead.
export const SETTLE_MS = 4000;

// Give up if no reading arrives at all within this time (location services
// off, or no signal).
export const LOCATION_TIMEOUT_MS = 15000;

// Readings with a timestamp this far from the phone's clock are timed from
// when they arrived instead, so a wrong timestamp can't make every reading
// look out of date.
const MAX_CLOCK_SKEW_MS = 60 * 60 * 1000;

// Console logs for following the location stream while developing. Prefixed
// with [GPS] so they're easy to filter. Never logged in production builds.
function log(...args) {
  if (typeof __DEV__ !== "undefined" && __DEV__) console.log("[GPS]", ...args);
}

// Rounds an accuracy for logging, e.g. "±12 m" ("±? m" if unknown).
const formatAccuracy = (accuracy) =>
  Number.isFinite(accuracy) ? `±${Math.round(accuracy)} m` : "±? m";

/**
 * Keeps one stream of location readings running and hands out the best
 * recent reading on request.
 *
 * Asking the phone for a brand-new reading every time is slow (often
 * several seconds), because the GPS has to get a fresh fix. With a stream
 * already running, a recent accurate reading is usually ready immediately.
 *
 * Plain class (no React) so the logic can be tested on its own. The app
 * shares one instance through LiveLocationProvider below, and screens get it
 * with useLiveLocation().
 */
export class LiveLocation {
  /**
   * @param locationApi expo-location, or a stand-in for testing
   * @param now Returns the current time in ms, replaceable for testing
   */
  constructor(locationApi = Location, now = () => Date.now()) {
    this.api = locationApi;
    this.now = now;
    this.fixes = []; // recent readings, oldest first
    this.subscription = null;
    this.starting = null; // in-flight start(), so callers share it
    this.generation = 0; // bumped by stop(), to cancel an in-flight start()
    this.listeners = new Set(); // called on every new reading
    this.bestLoggedAccuracy = Infinity; // for logging only
  }

  /**
   * Starts the stream if it isn't running.
   * @param prompt If true (the default), asks for location permission when it
   *   hasn't been granted yet. If false, only starts when permission was
   *   already granted, without showing a prompt.
   * @returns "granted", "denied" (no permission), "unavailable" (location
   *   services off, or the stream couldn't start) or "cancelled" (stop() was
   *   called before it finished starting)
   */
  start({ prompt = true } = {}) {
    if (this.subscription) return Promise.resolve("granted");
    // A silent start that's still checking permission must not swallow a
    // request that is allowed to prompt, so only share a matching attempt.
    if (this.starting && (this.startingPrompt || !prompt)) return this.starting;

    const generation = this.generation;
    const attempt = this.openStream(prompt, generation).finally(() => {
      if (this.starting === attempt) this.starting = null;
    });
    this.starting = attempt;
    this.startingPrompt = prompt;
    return attempt;
  }

  async openStream(prompt, generation) {
    try {
      let { status } = await this.api.getForegroundPermissionsAsync();
      if (status !== "granted" && prompt) {
        ({ status } = await this.api.requestForegroundPermissionsAsync());
      }
      if (status !== "granted") {
        log(
          prompt
            ? "Location permission denied: not tracking."
            : "Not started at launch: location permission not granted yet (asked when the map opens)."
        );
        return "denied";
      }

      const subscription = await this.api.watchPositionAsync(
        {
          accuracy: this.api.Accuracy.Highest,
          // Keep readings coming while the player stands still, so the
          // accuracy can keep improving.
          timeInterval: 1000, // Android only
          distanceInterval: 0,
        },
        (position) => this.addFix(position)
      );
      if (generation !== this.generation || this.subscription) {
        // stop() was called while starting, or another start() got there
        // first.
        subscription.remove();
        return this.subscription ? "granted" : "cancelled";
      }
      this.subscription = subscription;
      this.bestLoggedAccuracy = Infinity;
      log("Stream started. Waiting for the first reading...");
      return "granted";
    } catch (e) {
      log("Couldn't start the stream (location services off?):", e?.message ?? e);
      return "unavailable";
    }
  }

  /** Stops the stream, for example when the app goes to the background. */
  stop() {
    if (this.subscription) log("Stream stopped (app in background or closed).");
    this.generation++;
    this.starting = null;
    this.subscription?.remove();
    this.subscription = null;
  }

  addFix(position) {
    const coords = position?.coords;
    if (typeof coords?.latitude !== "number" || typeof coords?.longitude !== "number") {
      return;
    }
    const now = this.now();
    const time =
      typeof position.timestamp === "number" &&
      Math.abs(now - position.timestamp) <= MAX_CLOCK_SKEW_MS
        ? position.timestamp
        : now;
    const fix = {
      latitude: coords.latitude,
      longitude: coords.longitude,
      // Unknown accuracy counts as the worst possible, never as perfect.
      accuracy: typeof coords.accuracy === "number" ? coords.accuracy : Infinity,
      time,
    };
    this.fixes.push(fix);
    // Readings arrive about once a second, so only the first one and real
    // improvements (5 m+ more accurate) are logged.
    if (this.bestLoggedAccuracy === Infinity || fix.accuracy < this.bestLoggedAccuracy - 5) {
      log(
        `${this.bestLoggedAccuracy === Infinity ? "First reading" : "More accurate reading"}: ` +
          formatAccuracy(fix.accuracy)
      );
      this.bestLoggedAccuracy = fix.accuracy;
    }
    this.pruneOldFixes();
    for (const listener of [...this.listeners]) listener();
  }

  /**
   * Calls `listener` on every new reading.
   * @returns Function that stops calling it
   */
  onFix(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  pruneOldFixes() {
    const cutoff = this.now() - MAX_FIX_AGE_MS;
    this.fixes = this.fixes.filter((fix) => fix.time >= cutoff);
  }

  /** The most accurate reading from the last MAX_FIX_AGE_MS, or null. */
  bestRecentFix() {
    this.pruneOldFixes();
    let best = null;
    for (const fix of this.fixes) {
      // Prefer the newer reading when accuracy is equal.
      if (!best || fix.accuracy <= best.accuracy) best = fix;
    }
    return best;
  }

  /**
   * Gets the best reading available for deciding a find:
   *   - a recent reading accurate to GOOD_ACCURACY_M, as soon as there is one
   *     (immediately if the stream already has one);
   *   - otherwise, after SETTLE_MS, the most accurate recent reading;
   *   - if no reading arrives within LOCATION_TIMEOUT_MS, an error.
   *
   * @returns { fix: { latitude, longitude, accuracy, time } } or
   *   { error: "denied" | "unavailable" | "timeout" }
   */
  async getBestFix() {
    let status = await this.start();
    if (status === "cancelled") {
      // The stream was stopped while starting. On Android the permission
      // prompt itself can briefly put the app in the background, which stops
      // the stream; permission is granted by now, so start it again.
      status = await this.start({ prompt: false });
    }
    if (status === "cancelled") status = "unavailable";
    if (status !== "granted") {
      log(`Find: no reading (${status}).`);
      return { error: status };
    }

    const startedAt = this.now();
    return new Promise((resolve) => {
      let settled = false;
      let settleTimer;
      let timeoutTimer;

      const check = () => {
        const best = this.bestRecentFix();
        if (best && (settled || best.accuracy <= GOOD_ACCURACY_M)) {
          finish({ fix: best });
        }
      };
      const finish = (result) => {
        clearTimeout(settleTimer);
        clearTimeout(timeoutTimer);
        this.listeners.delete(check);
        const waited = this.now() - startedAt;
        log(
          result.fix
            ? `Find: using a reading ${formatAccuracy(result.fix.accuracy)} ` +
                `(waited ${waited} ms${settled ? ", best available after settling" : ""}).`
            : `Find: no reading after ${waited} ms (${result.error}).`
        );
        resolve(result);
      };

      this.listeners.add(check);
      settleTimer = setTimeout(() => {
        settled = true;
        check();
      }, SETTLE_MS);
      timeoutTimer = setTimeout(
        () => finish({ error: "timeout" }),
        LOCATION_TIMEOUT_MS
      );
      check();
    });
  }
}

const LiveLocationContext = createContext(null);

/**
 * Runs one location stream for the whole app, from launch, so a good reading
 * is usually ready before any screen needs it (the way map and ride-share
 * apps feel instant).
 *
 * - At launch it starts only if location permission was already granted: it
 *   never shows the permission prompt on its own. Screens that need location
 *   (the map) ask for permission when they open, and the stream then keeps
 *   running from there.
 * - Stops while the app is in the background, to save battery, and restarts
 *   when it comes back.
 */
export function LiveLocationProvider({ children }) {
  const liveRef = useRef(null);
  if (!liveRef.current) liveRef.current = new LiveLocation();

  useEffect(() => {
    const live = liveRef.current;
    if (AppState.currentState === "active") live.start({ prompt: false });
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") live.start({ prompt: false });
      else if (state === "background") live.stop();
    });
    return () => {
      subscription.remove();
      live.stop();
    };
  }, []);

  return (
    <LiveLocationContext.Provider value={liveRef.current}>
      {children}
    </LiveLocationContext.Provider>
  );
}

/**
 * The app's shared LiveLocation. Call getBestFix() on it to get a reading
 * for a find. Pass { prompt: true } from a screen that needs location as soon
 * as it opens: it asks for permission then (if not yet granted) and makes
 * sure the stream is running.
 */
export function useLiveLocation({ prompt = false } = {}) {
  const live = useContext(LiveLocationContext);
  if (!live) {
    throw new Error("useLiveLocation must be used inside LiveLocationProvider");
  }
  useEffect(() => {
    if (prompt) live.start({ prompt: true });
  }, [live, prompt]);
  return live;
}
