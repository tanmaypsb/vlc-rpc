const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { ActivityPublisher, toDiscordActivity } = require("../src/rpc/activityPublisher");
const { PlaybackController, normalizeStatus } = require("../src/vlc/playbackController");

class FakeTransport extends EventEmitter {
  constructor() {
    super();
    this.state = "disconnected";
    this.requests = [];
    this.closed = false;
    this.connectCalls = 0;
  }

  async connect() {
    this.connectCalls += 1;
    if (this.closed) throw new Error("closed");
  }

  ready() {
    this.state = "ready";
    this.emit("ready");
  }

  disconnect() {
    this.state = "disconnected";
    this.emit("disconnect", new Error("disconnected"));
  }

  request(command, args) {
    return new Promise((resolve, reject) => {
      this.requests.push({ command, args, resolve, reject });
    });
  }

  async close() {
    this.closed = true;
    this.state = "disconnected";
  }
}

function createFakeClock() {
  let nextId = 0; // Starts at 0 to verify falsy timer-ID handling.
  const timers = new Map();
  const scheduled = [];
  return {
    timers,
    scheduled,
    clock: {
      setTimeout(fn, ms) {
        const id = nextId++;
        timers.set(id, { id, fn, ms });
        scheduled.push(ms);
        return id;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    },
    activeCount() {
      return timers.size;
    },
    async runNext() {
      const next = timers.values().next().value;
      assert.ok(next, "expected a pending timer");
      timers.delete(next.id);
      next.fn();
      await flush();
      return next.ms;
    },
  };
}

async function flush(count = 6) {
  for (let i = 0; i < count; i += 1) await Promise.resolve();
}

test("toDiscordActivity preserves type, timestamps, assets, party, buttons, and clear payload", () => {
  const payload = toDiscordActivity({
    type: 2,
    details: "Song",
    state: "Artist - Album",
    startTimestamp: 1700000000000,
    endTimestamp: 1700000180000,
    largeImageKey: "vlc",
    largeImageText: "Album",
    smallImageKey: "playing",
    smallImageText: "Volume: 100%",
    partySize: 2,
    partyMax: 10,
    instance: true,
    buttons: [{ label: "Listen", url: "https://example.invalid" }],
  }, 4242);

  assert.equal(payload.pid, 4242);
  assert.equal(payload.activity.type, 2);
  assert.equal(payload.activity.details, "Song");
  assert.equal(payload.activity.state, "Artist - Album");
  assert.deepEqual(payload.activity.timestamps, { start: 1700000000000, end: 1700000180000 });
  assert.deepEqual(payload.activity.assets, {
    large_image: "vlc",
    large_text: "Album",
    small_image: "playing",
    small_text: "Volume: 100%",
  });
  assert.deepEqual(payload.activity.party, { size: [2, 10] });
  assert.deepEqual(payload.activity.buttons, [{ label: "Listen", url: "https://example.invalid" }]);
  assert.deepEqual(toDiscordActivity(null, 4242), { pid: 4242, activity: undefined });
});

test("publishes only after acknowledgement and deduplicates equivalent states", async () => {
  const transport = new FakeTransport();
  const publisher = new ActivityPublisher({ transport, pid: 100 });
  publisher.start();
  transport.ready();

  publisher.setDesired({ type: 2, details: "Track A", state: "playing" });
  await flush();
  assert.equal(transport.requests.length, 1);
  assert.equal(publisher.acknowledged, null);
  assert.ok(publisher.inFlight);

  // Duplicate while acknowledged is still null stays single-flight.
  publisher.setDesired({ type: 2, details: "Track A", state: "playing" });
  await flush();
  assert.equal(transport.requests.length, 1);

  transport.requests[0].resolve({});
  await flush();
  assert.equal(publisher.inFlight, null);
  assert.equal(publisher.acknowledged.details, "Track A");

  // Duplicate after acknowledgement is suppressed.
  publisher.setDesired({ type: 2, details: "Track A", state: "playing" });
  await flush();
  assert.equal(transport.requests.length, 1);

  await publisher.shutdown();
});

test("enforces single in-flight request and prevents stale acks from suppressing newer state", async () => {
  const transport = new FakeTransport();
  const publisher = new ActivityPublisher({ transport, pid: 100 });
  publisher.start();
  transport.ready();

  publisher.setDesired({ type: 2, details: "Track A" });
  await flush();
  assert.equal(transport.requests.length, 1);

  // Newer desired states arrive while Track A is in flight.
  publisher.setDesired({ type: 2, details: "Track B" });
  publisher.setDesired({ type: 2, details: "Track C" });
  await flush();
  assert.equal(transport.requests.length, 1);

  // Stale ack for Track A must immediately publish latest desired Track C (skipping B).
  transport.requests[0].resolve({});
  await flush();
  assert.equal(transport.requests.length, 2);
  assert.equal(transport.requests[1].args.activity.details, "Track C");
  assert.equal(publisher.acknowledged.details, "Track A");

  transport.requests[1].resolve({});
  await flush();
  assert.equal(publisher.acknowledged.details, "Track C");
  assert.equal(publisher.inFlight, null);

  await publisher.shutdown();
});

test("retains latest desired state while disconnected and republishes after READY", async () => {
  const transport = new FakeTransport();
  const publisher = new ActivityPublisher({ transport, pid: 100 });
  publisher.start();

  publisher.setDesired({ type: 2, details: "Old" });
  publisher.setDesired({ type: 3, details: "Latest Video" });
  await flush();
  assert.equal(transport.requests.length, 0);

  transport.ready();
  await flush();
  assert.equal(transport.requests.length, 1);
  assert.equal(transport.requests[0].args.activity.details, "Latest Video");
  assert.equal(transport.requests[0].args.activity.type, 3);
  transport.requests[0].resolve({});
  await flush();
  assert.equal(publisher.acknowledged.details, "Latest Video");

  // Reconnect must clear acknowledged state and republish latest desired activity.
  transport.disconnect();
  assert.equal(publisher.acknowledged, null);
  transport.ready();
  await flush();
  assert.equal(transport.requests.length, 2);
  assert.equal(transport.requests[1].args.activity.details, "Latest Video");
  transport.requests[1].resolve({});
  await flush();
  assert.equal(publisher.acknowledged.details, "Latest Video");

  await publisher.shutdown();
});

test("clear (null) while disconnected sends clear activity after reconnect", async () => {
  const transport = new FakeTransport();
  const publisher = new ActivityPublisher({ transport, pid: 100 });
  publisher.start();
  transport.ready();

  publisher.setDesired({ type: 2, details: "Track A" });
  await flush();
  transport.requests[0].resolve({});
  await flush();

  transport.disconnect();
  publisher.setDesired(null);
  transport.ready();
  await flush();
  assert.equal(transport.requests.length, 2);
  assert.deepEqual(transport.requests[1].args, { pid: 100, activity: undefined });

  transport.requests[1].resolve({});
  await flush();
  assert.equal(publisher.acknowledged, null);
  assert.equal(publisher.desired, null);
  assert.equal(publisher.hasDesired, true);

  await publisher.shutdown();
});

test("stale responses from prior connection epoch cannot acknowledge new connection", async () => {
  const transport = new FakeTransport();
  const publisher = new ActivityPublisher({ transport, pid: 100 });
  publisher.start();
  transport.ready();

  publisher.setDesired({ type: 2, details: "Track A" });
  await flush();
  assert.equal(transport.requests.length, 1);

  // Disconnect and reconnect before first request resolves.
  transport.disconnect();
  transport.ready();
  await flush();
  assert.equal(publisher.inFlight.epoch, 1);

  // Late ack from epoch 1 must be ignored after epoch advances.
  transport.requests[0].resolve({});
  await flush();
  assert.equal(publisher.acknowledged, null);

  await publisher.shutdown();
});

test("failed acknowledgements and timeouts use bounded exponential retry", async () => {
  const fake = createFakeClock();
  const transport = new FakeTransport();
  const diagnostics = [];
  const publisher = new ActivityPublisher({
    transport,
    pid: 100,
    clock: fake.clock,
    retryBaseMs: 1000,
    retryMaxMs: 4000,
    maxRetries: 3,
  });
  publisher.on("diagnostic", (msg) => diagnostics.push(msg));
  publisher.start();
  transport.ready();

  publisher.setDesired({ type: 2, details: "Flaky" });
  await flush();
  transport.requests[0].reject(new Error("timeout"));
  await flush();
  assert.equal(fake.scheduled.at(-1), 1000);

  await fake.runNext(); // attempt 2
  transport.requests[1].reject(new Error("rejected"));
  await flush();
  assert.equal(fake.scheduled.at(-1), 2000);

  await fake.runNext(); // attempt 3
  transport.requests[2].reject(new Error("timeout"));
  await flush();
  assert.equal(fake.scheduled.at(-1), 4000);

  await fake.runNext(); // attempt 4 (final retry)
  transport.requests[3].reject(new Error("timeout"));
  await flush();
  assert.equal(fake.activeCount(), 0); // Stopped at maxRetries.
  assert.ok(diagnostics.includes("Discord activity retry limit reached"));

  // A new desired state resets retry budget and publishes immediately.
  publisher.setDesired({ type: 2, details: "Fresh" });
  await flush();
  assert.equal(transport.requests.length, 5);
  assert.equal(transport.requests[4].args.activity.details, "Fresh");
  transport.requests[4].resolve({});
  await flush();
  assert.equal(publisher.acknowledged.details, "Fresh");

  await publisher.shutdown();
});

test("reconnect resets retry exhaustion and republishes retained desired state", async () => {
  const fake = createFakeClock();
  const transport = new FakeTransport();
  const publisher = new ActivityPublisher({
    transport,
    pid: 100,
    clock: fake.clock,
    retryBaseMs: 500,
    retryMaxMs: 2000,
    maxRetries: 1,
  });
  publisher.start();
  transport.ready();

  publisher.setDesired({ type: 2, details: "Stuck Track" });
  await flush();
  transport.requests[0].reject(new Error("timeout"));
  await flush();
  await fake.runNext();
  transport.requests[1].reject(new Error("timeout"));
  await flush();
  assert.equal(fake.activeCount(), 0); // Exhausted retries.

  // Duplicate same desired state must not bypass active retry backoff or exhaustion.
  publisher.setDesired({ type: 2, details: "Stuck Track" });
  await flush();
  assert.equal(transport.requests.length, 2);

  // Reconnect must reset retries and republish the retained desired track.
  transport.disconnect();
  transport.ready();
  await flush();
  assert.equal(transport.requests.length, 3);
  assert.equal(transport.requests[2].args.activity.details, "Stuck Track");
  transport.requests[2].resolve({});
  await flush();
  assert.equal(publisher.acknowledged.details, "Stuck Track");

  await publisher.shutdown();
});

test("re-submitting identical desired state cannot bypass pending retry backoff", async () => {
  const fake = createFakeClock();
  const transport = new FakeTransport();
  const publisher = new ActivityPublisher({
    transport,
    pid: 100,
    clock: fake.clock,
    retryBaseMs: 1000,
    retryMaxMs: 4000,
    maxRetries: 3,
  });
  publisher.start();
  transport.ready();

  publisher.setDesired({ type: 2, details: "Track A" });
  await flush();
  transport.requests[0].reject(new Error("timeout"));
  await flush();
  assert.equal(fake.activeCount(), 1);
  assert.equal(fake.scheduled.at(-1), 1000);

  // Re-submitting identical state must keep the pending retry timer intact.
  publisher.setDesired({ type: 2, details: "Track A" });
  await flush();
  assert.equal(transport.requests.length, 1);
  assert.equal(fake.activeCount(), 1);

  await publisher.shutdown();
});

test("shutdown cancels retries, detaches listeners, and ignores future updates", async () => {
  const fake = createFakeClock();
  const transport = new FakeTransport();
  const publisher = new ActivityPublisher({ transport, pid: 100, clock: fake.clock });
  publisher.start();
  transport.ready();

  publisher.setDesired({ type: 2, details: "Track A" });
  await flush();
  transport.requests[0].reject(new Error("timeout"));
  await flush();
  assert.equal(fake.activeCount(), 1);

  await publisher.shutdown();
  assert.equal(fake.activeCount(), 0);
  assert.equal(transport.closed, true);

  publisher.setDesired({ type: 2, details: "After Shutdown" });
  transport.ready();
  await flush();
  assert.equal(transport.requests.length, 1);
});

test("integrates with PlaybackController without blocking polling", async () => {
  const transport = new FakeTransport();
  const publisher = new ActivityPublisher({ transport, pid: 100 });
  const controller = new PlaybackController({
    poll: async () => null,
    publish: (activity) => publisher.setDesired(activity),
    formatter: async (raw) => ({
      type: 2,
      details: raw.information.category.meta.title,
      state: raw.state,
    }),
    clock: () => 100000,
  });

  publisher.start();
  await controller.handle(normalizeStatus({
    state: "playing",
    time: 12,
    length: 120,
    rate: 1,
    information: { category: { meta: { filename: "song.flac", title: "Song" } } },
  }));
  assert.equal(publisher.desired.details, "Song");
  assert.equal(publisher.acknowledged, null);

  transport.ready();
  await flush();
  assert.equal(transport.requests.length, 1);
  assert.equal(transport.requests[0].args.activity.type, 2);
  assert.equal(transport.requests[0].args.activity.timestamps.start, 88000);
  assert.equal(transport.requests[0].args.activity.timestamps.end, 208000);

  transport.requests[0].resolve({});
  await flush();
  assert.equal(publisher.acknowledged.details, "Song");

  await controller.handle({ state: "stopped" });
  await flush();
  assert.equal(transport.requests.length, 2);
  assert.deepEqual(transport.requests[1].args, { pid: 100, activity: undefined });

  transport.requests[1].resolve({});
  await flush();
  await publisher.shutdown();
});
