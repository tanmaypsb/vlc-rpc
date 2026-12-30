const test = require("node:test");
const assert = require("node:assert/strict");
const {
  basenameOnly,
  cleanVideoTitle,
  cleanAudioFallbackTitle,
  parseTvEpisode,
  safeHostLabel,
} = require("../src/rpc/metadata");
const formatActivity = require("../src/rpc/format");

test("cleanVideoTitle preserves movie name and release year while stripping tags and paths", () => {
  assert.equal(
    cleanVideoTitle("The Witch (2015) 1080p BluRay ORG. [Dual Audio].mkv"),
    "The Witch (2015)"
  );
  assert.equal(
    cleanVideoTitle("C:\\Users\\private\\Movies\\Inception (2010) [1080p] [BluRay].mp4"),
    "Inception (2010)"
  );
  assert.equal(
    cleanVideoTitle("/home/user/Videos/Blade.Runner.2049.2017.2160p.UHD.BluRay.x265.HDR.mkv"),
    "Blade Runner 2049 2017"
  );
  assert.equal(
    cleanVideoTitle("https://example.invalid/media/Dune.2021.1080p.WEBRip.mp4?token=secret"),
    "Dune 2021"
  );
  assert.equal(cleanVideoTitle(""), "Video");
  assert.equal(cleanVideoTitle(null), "Video");
});

test("parseTvEpisode extracts show name, season, and episode without path leakage", () => {
  assert.deepEqual(
    parseTvEpisode("C:\\TV\\Breaking.Bad.S02E05.720p.BluRay.x264.mkv"),
    { showName: "Breaking Bad", season: 2, episode: 5 }
  );
  assert.deepEqual(
    parseTvEpisode("/shows/Severance.1x03.1080p.WEB-DL.mkv"),
    { showName: "Severance", season: 1, episode: 3 }
  );
  assert.deepEqual(
    parseTvEpisode("Show.Name.E12.HDTV.mp4"),
    { showName: "Show Name", season: undefined, episode: 12 }
  );
  assert.equal(parseTvEpisode("The Witch (2015) 1080p BluRay.mkv"), null);
});

test("privacy helpers strip paths, query parameters, and credentials", () => {
  assert.equal(
    basenameOnly("https://user:pass@example.invalid/a/b/clip.mp4?token=abc#t=10"),
    "clip.mp4"
  );
  assert.equal(basenameOnly("D:\\SecretFolder\\secret_movie.mkv"), "secret_movie.mkv");
  assert.equal(cleanAudioFallbackTitle("/music/Artist/Track.flac"), "Track");
  assert.equal(safeHostLabel("https://www.youtube.com/watch?v=private&token=xyz"), "www.youtube.com");
  assert.equal(basenameOnly("https://example.invalid/clip.mp4%3Ftoken%3Dprivate"), "clip.mp4");
});

test("formatActivity prefers cleaned filename for videos and ignores promotional title", async () => {
  const activity = await formatActivity({
    state: "playing",
    time: 10,
    length: 5400,
    volume: 256,
    stats: { decodedvideo: 12 },
    information: {
      category: {
        meta: {
          filename: "C:\\Users\\alice\\Movies\\The Witch (2015) 1080p BluRay ORG. [Dual Audio].mkv",
          title: "Download Free Movies at PromoSite.example",
        },
      },
    },
  });

  assert.equal(activity.type, 3);
  assert.equal(activity.details, "The Witch (2015)  ".substring(0, 128));
  assert.ok(!activity.details.includes("PromoSite"));
  assert.ok(!activity.details.includes("Users"));
  assert.ok(!activity.details.includes(".mkv"));
});

test("formatActivity preserves valid embedded music title and artist metadata", async () => {
  const activity = await formatActivity({
    state: "playing",
    time: 30,
    length: 200,
    volume: 256,
    stats: { decodedvideo: 0 },
    information: {
      category: {
        meta: {
          filename: "/home/alice/Music/01_track.flac",
          title: "Time",
          artist: "Pink Floyd",
          album: "The Dark Side of the Moon",
        },
      },
    },
  });

  assert.equal(activity.type, 2);
  assert.equal(activity.details.trim(), "Time");
  assert.equal(activity.state.trim(), "Pink Floyd - The Dark Side of the Moon");
});

test("formatActivity handles YouTube URL privacy and malformed metadata safely", async () => {
  const yt = await formatActivity({
    state: "playing",
    time: 5,
    length: 60,
    volume: 256,
    stats: { decodedvideo: 4 },
    information: {
      category: {
        meta: {
          filename: "watch.mp4",
          url: "https://www.youtube.com/watch?v=abc123&token=secret",
          "YouTube Start Time": "0",
        },
      },
    },
  });
  assert.equal(yt.largeImageKey, "vlc");
  assert.equal(yt.smallImageKey, "playing");
  assert.equal(yt.largeImageText.trim(), "www.youtube.com");
  assert.ok(!yt.largeImageText.includes("token=secret"));
  assert.ok(!yt.largeImageText.includes("abc123"));
  const stream = await formatActivity({
    state: "playing", volume: 100,
    information: { category: { meta: {
      title: "C:\\private\\Track.flac",
      now_playing: "https://user:pass@example.invalid/track?token=private",
    } } },
  });
  assert.doesNotMatch(JSON.stringify(stream), /private|user:pass|token=/);
});

test("formatter emits only supported playback assets for legacy and unknown states", async () => {
  const config = require("../src/helpers/configLoader").getOrInit("config.js");
  const previous = config.rpc.largeIcon;
  config.rpc.largeIcon = "vlcneon";
  try {
    for (const state of ["playing", "paused", "stopped", "buffering", "unavailable"]) {
      const activity = await formatActivity({
        state, volume: 100,
        information: { category: { meta: { title: "Fixture" } } },
      });
      assert.equal(activity.largeImageKey, "vlc");
      if (["playing", "paused", "stopped"].includes(state)) {
        assert.equal(activity.smallImageKey, state);
      } else {
        assert.equal(activity.smallImageKey, undefined);
        assert.equal(activity.smallImageText, undefined);
      }
    }
  } finally {
    if (previous === undefined) delete config.rpc.largeIcon;
    else config.rpc.largeIcon = previous;
  }
});
