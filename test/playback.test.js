const test = require("node:test");
const assert = require("node:assert/strict");
const { PlaybackController, normalizeStatus } = require("../src/vlc/playbackController");

function fixture(state, time = 0, filename = "track-a", extra = {}) {
  return {
    state,
    time,
    length: 180,
    rate: 1,
    information: { category: { meta: { filename, title: filename, artist: "Fixture" } } },
    stats: { decodedvideo: 0 },
    volume: 256,
    ...extra,
  };
}

function setup(options = {}) {
  let now = 100000;
  const published = [];
  const controller = new PlaybackController({
    poll: async () => fixture("playing"),
    publish: async (activity) => published.push(activity),
    formatter: async (status) => ({ details: status.information.category.meta.title, state: status.state }),
    clock: () => now,
    pauseGraceMs: 30000,
    ...options,
  });
  return { controller, published, advance: (ms) => { now += ms; }, time: () => now };
}

test("normalizes all states and malformed VLC responses safely", () => {
  assert.equal(normalizeStatus(fixture("playing")).state, "playing");
  assert.equal(normalizeStatus(fixture("paused")).state, "paused");
  assert.equal(normalizeStatus(fixture("stopped")).state, "stopped");
  assert.equal(normalizeStatus(null).state, "unavailable");
  assert.equal(normalizeStatus({ state: "playing" }).state, "unavailable");
  assert.equal(normalizeStatus(fixture("playing", "bad")).position, 0);
});

test("playing, pause grace, resume and pause expiry follow elapsed time", async () => {
  const { controller, published, advance } = setup();
  await controller.handle(normalizeStatus(fixture("playing", 10)));
  assert.equal(published.length, 1);
  await controller.handle(normalizeStatus(fixture("paused", 10)));
  assert.equal(published.length, 2);
  advance(29000);
  await controller.handle(normalizeStatus(fixture("paused", 10)));
  assert.equal(published.length, 2);
  advance(1000);
  await controller.handle(normalizeStatus(fixture("paused", 10)));
  assert.equal(published.at(-1), null);
  await controller.handle(normalizeStatus(fixture("playing", 10)));
  assert.equal(published.at(-1).state, "playing");
});

test("forward and backward seeks reset playback timestamps", async () => {
  const { controller, published, advance, time } = setup();
  await controller.handle(normalizeStatus(fixture("playing", 10)));
  const initial = published.at(-1).startTimestamp;
  advance(1000);
  await controller.handle(normalizeStatus(fixture("playing", 50)));
  const forward = published.at(-1).startTimestamp;
  assert.ok(forward < initial - 30000);
  advance(1000);
  await controller.handle(normalizeStatus(fixture("playing", 5)));
  assert.ok(published.at(-1).startTimestamp > forward + 30000);
  assert.equal(published.at(-1).endTimestamp, published.at(-1).startTimestamp + 180000);
  assert.ok(time() > 0);
});

test("media changes publish new activity and equivalent states deduplicate", async () => {
  const { controller, published, advance } = setup();
  await controller.handle(normalizeStatus(fixture("playing", 1)));
  advance(1000);
  await controller.handle(normalizeStatus(fixture("playing", 2)));
  assert.equal(published.length, 1);
  await controller.handle(normalizeStatus(fixture("playing", 2, "track-b")));
  assert.equal(published.length, 2);
  assert.equal(published.at(-1).details, "track-b");
});

test("stop and VLC loss clear desired activity once and recover", async () => {
  const { controller, published } = setup();
  await controller.handle(normalizeStatus(fixture("playing")));
  await controller.handle(normalizeStatus(fixture("stopped")));
  await controller.handle({ state: "unavailable" });
  assert.equal(published.filter((item) => item === null).length, 1);
  await controller.handle(normalizeStatus(fixture("playing", 3, "track-c")));
  assert.equal(published.at(-1).details, "track-c");
});

test("polling is single-flight", async () => {
  let resolvePoll;
  let calls = 0;
  const { controller } = setup({
    poll: () => {
      calls += 1;
      return new Promise((resolve) => { resolvePoll = resolve; });
    },
  });
  const first = controller.tick();
  await controller.tick();
  assert.equal(calls, 1);
  resolvePoll(fixture("playing"));
  await first;
});

test("stale asynchronous formatting cannot publish after VLC loss", async () => {
  let finishFormat;
  const { controller, published } = setup({
    formatter: () => new Promise((resolve) => { finishFormat = resolve; }),
  });
  const formatting = controller.handle(normalizeStatus(fixture("playing")));
  await controller.handle({ state: "unavailable" });
  finishFormat({ details: "stale" });
  await formatting;
  assert.deepEqual(published, [null]);
});
