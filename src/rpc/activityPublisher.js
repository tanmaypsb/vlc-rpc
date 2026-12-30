const { EventEmitter } = require("node:events");

const MAX_UNIX_TIMESTAMP_MS = 2147483647000;

function normalizeTimestamp(value) {
  if (value === undefined || value === null) return undefined;
  const ms = value instanceof Date ? Math.round(value.getTime()) : Math.round(Number(value));
  if (!Number.isFinite(ms)) return undefined;
  if (ms > MAX_UNIX_TIMESTAMP_MS) {
    throw new RangeError("Activity timestamp exceeds supported Unix range");
  }
  return ms;
}

function toDiscordActivity(activity, pid = process.pid) {
  if (activity === null || activity === undefined) {
    return { pid, activity: undefined };
  }
  const payload = {
    instance: Boolean(activity.instance),
  };
  if (Number.isInteger(activity.type)) {
    payload.type = activity.type;
  }
  if (typeof activity.details === "string") {
    payload.details = activity.details;
  }
  if (typeof activity.state === "string") {
    payload.state = activity.state;
  }
  const start = normalizeTimestamp(activity.startTimestamp);
  const end = normalizeTimestamp(activity.endTimestamp);
  if (start !== undefined || end !== undefined) {
    payload.timestamps = {};
    if (start !== undefined) payload.timestamps.start = start;
    if (end !== undefined) payload.timestamps.end = end;
  }
  if (
    activity.largeImageKey || activity.largeImageText ||
    activity.smallImageKey || activity.smallImageText
  ) {
    payload.assets = {};
    if (activity.largeImageKey) payload.assets.large_image = activity.largeImageKey;
    if (activity.largeImageText) payload.assets.large_text = activity.largeImageText;
    if (activity.smallImageKey) payload.assets.small_image = activity.smallImageKey;
    if (activity.smallImageText) payload.assets.small_text = activity.smallImageText;
  }
  if (activity.partyId || activity.partySize || activity.partyMax) {
    payload.party = {};
    if (activity.partyId) payload.party.id = activity.partyId;
    if (activity.partySize !== undefined || activity.partyMax !== undefined) {
      payload.party.size = [activity.partySize, activity.partyMax];
    }
  }
  if (Array.isArray(activity.buttons) && activity.buttons.length > 0) {
    payload.buttons = activity.buttons.map((button) => ({
      label: button.label,
      url: button.url,
    }));
  }
  return { pid, activity: payload };
}

class ActivityPublisher extends EventEmitter {
  constructor({
    transport,
    pid = process.pid,
    clock = { setTimeout, clearTimeout },
    retryBaseMs = 1000,
    retryMaxMs = 30000,
    maxRetries = 5,
  } = {}) {
    super();
    if (!transport) throw new TypeError("ActivityPublisher requires a transport");
    this.transport = transport;
    this.pid = pid;
    this.clock = clock;
    this.retryBaseMs = retryBaseMs;
    this.retryMaxMs = retryMaxMs;
    this.maxRetries = maxRetries;

    this.hasDesired = false;
    this.desired = null;
    this.desiredSerialized = undefined;
    this.desiredVersion = 0;

    this.inFlight = null;

    this.acknowledged = null;
    this.acknowledgedSerialized = undefined;

    this.epoch = 0;
    this.retryCount = 0;
    this.retryDelayMs = Math.min(retryBaseMs, retryMaxMs);
    this.retryTimer = null;

    this.started = false;
    this.closed = false;
    this.shutdownPromise = null;

    this.onReady = () => {
      if (this.closed) return;
      this.epoch += 1;
      this.acknowledged = null;
      this.acknowledgedSerialized = undefined;
      this.resetRetries();
      this.flush();
    };
    this.onDisconnect = () => {
      if (this.closed) return;
      this.epoch += 1;
      this.acknowledged = null;
      this.acknowledgedSerialized = undefined;
      this.clearRetryTimer();
    };
  }

  start() {
    if (this.closed || this.started) return;
    this.started = true;
    this.transport.on("ready", this.onReady);
    this.transport.on("disconnect", this.onDisconnect);
    if (this.transport.state === "ready") {
      this.onReady();
      return;
    }
    void Promise.resolve(this.transport.connect()).catch(() => {
      this.emit("diagnostic", "Initial Discord IPC connection deferred");
    });
  }

  setDesired(activity) {
    if (this.closed) return;
    const normalized = activity === null || activity === undefined ? null : { ...activity };
    const serialized = JSON.stringify(toDiscordActivity(normalized, this.pid));
    const changed = serialized !== this.desiredSerialized || !this.hasDesired;
    this.hasDesired = true;
    this.desired = normalized;
    this.desiredSerialized = serialized;
    if (changed) {
      this.desiredVersion += 1;
      this.resetRetries();
      this.flush();
    } else if (this.retryTimer === null && this.retryCount < this.maxRetries) {
      this.flush();
    }
  }

  flush() {
    if (this.closed || !this.hasDesired || this.inFlight !== null) return;
    if (this.transport.state !== "ready") return;
    if (this.desiredSerialized === this.acknowledgedSerialized) return;
    this.clearRetryTimer();

    const snapshot = {
      version: this.desiredVersion,
      serialized: this.desiredSerialized,
      epoch: this.epoch,
      activity: this.desired,
    };
    this.inFlight = snapshot;

    let payload;
    try {
      payload = toDiscordActivity(snapshot.activity, this.pid);
    } catch {
      this.inFlight = null;
      this.emit("diagnostic", "Rejected invalid Discord activity payload");
      return;
    }

    Promise.resolve()
      .then(() => this.transport.request("SET_ACTIVITY", payload))
      .then(() => {
        if (this.inFlight === snapshot) this.inFlight = null;
        if (this.closed || snapshot.epoch !== this.epoch) return;
        this.acknowledged = snapshot.activity;
        this.acknowledgedSerialized = snapshot.serialized;
        this.resetRetries();
        this.emit("published", snapshot.activity === null ? "clear" : "set");
        if (this.transport.state === "ready" && this.desiredSerialized !== this.acknowledgedSerialized) {
          this.flush();
        }
      })
      .catch(() => {
        if (this.inFlight === snapshot) this.inFlight = null;
        if (this.closed) return;
        this.emit("diagnostic", "Discord activity publication failed");
        if (this.transport.state !== "ready") return;
        if (snapshot.epoch !== this.epoch || snapshot.version !== this.desiredVersion) {
          this.resetRetries();
          this.flush();
          return;
        }
        this.scheduleRetry();
      });
  }

  scheduleRetry() {
    if (this.closed || this.retryTimer !== null) return;
    if (this.retryCount >= this.maxRetries) {
      this.emit("diagnostic", "Discord activity retry limit reached");
      return;
    }
    const delay = Math.min(this.retryMaxMs, this.retryDelayMs);
    this.retryCount += 1;
    this.retryDelayMs = Math.min(this.retryMaxMs, delay * 2);
    this.retryTimer = this.clock.setTimeout(() => {
      this.retryTimer = null;
      if (!this.closed && this.transport.state === "ready") {
        this.flush();
      }
    }, delay);
  }

  resetRetries() {
    this.retryCount = 0;
    this.retryDelayMs = Math.min(this.retryBaseMs, this.retryMaxMs);
    this.clearRetryTimer();
  }

  clearRetryTimer() {
    if (this.retryTimer !== null) {
      this.clock.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  shutdown(timeoutMs = 1000) {
    if (this.shutdownPromise) return this.shutdownPromise;
    this.closed = true;
    this.clearRetryTimer();
    this.transport.removeListener("ready", this.onReady);
    this.transport.removeListener("disconnect", this.onDisconnect);
    this.epoch += 1;
    this.inFlight = null;
    this.shutdownPromise = Promise.resolve(this.transport.close(timeoutMs));
    return this.shutdownPromise;
  }
}

module.exports = { ActivityPublisher, toDiscordActivity };
