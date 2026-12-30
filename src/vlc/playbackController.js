const format = require("../rpc/format.js");

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeStatus(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.state !== "string") return { state: "unavailable" };
  const state = raw.state.toLowerCase();
  if (state === "stopped") return { state: "stopped", raw };
  if (state !== "playing" && state !== "paused") return { state: "unavailable" };
  const meta = raw.information && raw.information.category && raw.information.category.meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return { state: "unavailable" };
  const rateValue = finiteNumber(raw.rate, 1);
  const position = Math.max(0, finiteNumber(raw.time));
  const duration = Math.max(0, finiteNumber(raw.length));
  return {
    state,
    raw,
    meta,
    position,
    duration,
    rate: rateValue > 0 ? rateValue : 1,
    identity: String(meta.filename || meta.url || meta.now_playing || meta.title || "")
  };
}

class PlaybackController {
  constructor({ poll, publish, interval = 1000, pauseGraceMs = 30000, clock = Date.now, formatter = format }) {
    this.poll = poll;
    this.publish = publish;
    this.interval = interval;
    this.pauseGraceMs = pauseGraceMs;
    this.clock = clock;
    this.formatter = formatter;
    this.inFlight = false;
    this.timer = null;
    this.lastPublished = undefined;
    this.lastState = "unavailable";
    this.lastIdentity = "";
    this.lastPosition = 0;
    this.lastObservedAt = 0;
    this.lastRate = 1;
    this.pauseStartedAt = null;
    this.anchorMs = null;
    this.generation = 0;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, this.interval);
    void this.tick();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.generation += 1;
  }

  async tick() {
    if (this.inFlight) return;
    this.inFlight = true;
    try {
      await this.handle(normalizeStatus(await this.poll()));
    } catch {
      await this.handle({ state: "unavailable" });
    } finally {
      this.inFlight = false;
    }
  }

  async handle(status) {
    const now = this.clock();
    if (status.state === "unavailable" || status.state === "stopped") {
      this.generation += 1;
      this.lastState = status.state;
      this.pauseStartedAt = null;
      this.anchorMs = null;
      await this.publishOnce(null);
      return;
    }

    const changedMedia = status.identity !== this.lastIdentity;
    const resumed = this.lastState === "paused" && status.state === "playing";
    const expected = this.lastPosition + (now - this.lastObservedAt) / 1000 * this.lastRate;
    const sought = this.lastState === status.state && !changedMedia && Math.abs(status.position - expected) > 3;
    if (changedMedia || resumed || sought || this.anchorMs === null) {
      this.generation += 1;
      this.anchorMs = now - status.position / status.rate * 1000;
    }
    if (status.state === "paused") {
      if (this.pauseStartedAt === null) this.pauseStartedAt = now;
      if (now - this.pauseStartedAt >= this.pauseGraceMs) {
        this.lastState = status.state;
        await this.publishOnce(null);
        this.remember(status, now);
        return;
      }
    } else {
      this.pauseStartedAt = null;
    }

    const generation = this.generation;
    const activity = await this.formatter(status.raw);
    if (generation !== this.generation) return;
    if (status.state === "playing" && status.duration > 0) {
      activity.startTimestamp = Math.round(this.anchorMs);
      activity.endTimestamp = Math.round(this.anchorMs + status.duration / status.rate * 1000);
    } else {
      delete activity.startTimestamp;
      delete activity.endTimestamp;
    }
    this.lastState = status.state;
    await this.publishOnce(activity);
    this.remember(status, now);
  }

  remember(status, now) {
    this.lastIdentity = status.identity;
    this.lastPosition = status.position;
    this.lastRate = status.rate;
    this.lastObservedAt = now;
  }

  async publishOnce(activity) {
    const serialized = activity === null ? null : JSON.stringify(activity);
    if (serialized === this.lastPublished) return;
    this.lastPublished = serialized;
    await this.publish(activity);
  }
}

module.exports = { PlaybackController, normalizeStatus };
