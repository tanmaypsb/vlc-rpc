const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const configLoader = require("../src/helpers/configLoader");
const {
  applyVlcRcPatch,
  restoreVlcRcSettings,
  checkPortAvailable,
  detectVlcExecutable,
} = require("../src/helpers/vlcConfig");

test("configLoader respects VLC_RPC_CONFIG_DIR override", () => {
  const prev = process.env.VLC_RPC_CONFIG_DIR;
  const dir = path.join(os.tmpdir(), `vlc-rpc-env-${Date.now()}`);
  process.env.VLC_RPC_CONFIG_DIR = dir;
  try {
    assert.equal(configLoader.getConfigDir(), dir);
    assert.equal(configLoader.getConfigPath("config.js"), path.join(dir, "config.js"));
  } finally {
    if (prev === undefined) delete process.env.VLC_RPC_CONFIG_DIR;
    else process.env.VLC_RPC_CONFIG_DIR = prev;
  }
});

test("config migration selects the new default while preserving custom IDs and source files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vlc-rpc-migration-"));
  const previous = process.env.VLC_RPC_CONFIG_DIR;
  const current = "1587782780748832932";
  try {
    process.env.VLC_RPC_CONFIG_DIR = path.join(root, "fresh");
    assert.equal(configLoader.getOrInit("config.js").rpc.id, current);
    for (const [sourceId, expected] of [
      ["1032293686098272316", current],
      [current, current],
      ["1234567890123456789", "1234567890123456789"],
    ]) {
      const dir = path.join(root, sourceId);
      fs.mkdirSync(dir);
      process.env.VLC_RPC_CONFIG_DIR = dir;
      const file = path.join(dir, "config.js");
      const source = `// Keep my settings\r\nmodule.exports = { rpc: { id: "${sourceId}", sleepTime: 20 }, vlc: { port: 9090 } };\r\n`;
      fs.writeFileSync(file, source);
      const config = configLoader.getOrInit("config.js");
      assert.equal(config.rpc.id, expected);
      assert.equal(config.rpc.sleepTime, 20);
      assert.equal(config.vlc.port, 9090);
      assert.equal(fs.readFileSync(file, "utf8"), source);
    }
  } finally {
    if (previous === undefined) delete process.env.VLC_RPC_CONFIG_DIR;
    else process.env.VLC_RPC_CONFIG_DIR = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("restoreVlcRcSettings restores unchanged keys and preserves subsequent user edits", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vlc-rpc-restore-"));
  const vlcrcPath = path.join(dir, "vlcrc");
  const manifestPath = path.join(dir, "manifest.json");
  try {
    fs.writeFileSync(vlcrcPath, "[core]\nextraintf=logger\n[http]\nhttp-port=9090\n", "utf8");
    const options = {
      vlcrcPath,
      manifestPath,
      host: "127.0.0.1",
      port: 8080,
      password: "a-very-long-fixture-password-1234",
      singleInstance: true,
    };
    const first = applyVlcRcPatch(options);
    assert.equal(applyVlcRcPatch(options).backupPath, first.backupPath);
    assert.match(fs.readFileSync(vlcrcPath, "utf8"), /extraintf=logger:http/);

    // User later edits http-port manually — restore must preserve that change!
    const current = fs.readFileSync(vlcrcPath, "utf8").replace("http-port=8080", "http-port=9999");
    fs.writeFileSync(vlcrcPath, current, "utf8");

    const result = restoreVlcRcSettings({ vlcrcPath, manifestPath });
    assert.ok(result.skippedKeys.includes("http-port"));
    assert.ok(result.restoredKeys.includes("extraintf"));
    assert.ok(result.restoredKeys.includes("http-password"));

    const after = fs.readFileSync(vlcrcPath, "utf8");
    assert.ok(after.includes("http-port=9999"));
    assert.ok(after.includes("extraintf=logger\n"));
    assert.equal(fs.existsSync(manifestPath), false);
    assert.ok(!after.includes("extraintf=http"));
    assert.ok(!after.includes("http-password=a-very-long-fixture-password-1234"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("checkPortAvailable detects occupied and free loopback ports", async () => {
  const server = net.createServer();
  await new Promise((resolve) => server.listen({ host: "127.0.0.1", port: 0 }, resolve));
  const { port } = server.address();
  try {
    const busy = await checkPortAvailable("127.0.0.1", port);
    assert.equal(busy.available, false);
    assert.equal(busy.reason, "in-use");

    const badHost = await checkPortAvailable("0.0.0.0", port);
    assert.equal(badHost.available, false);
    assert.equal(badHost.reason, "non-loopback-host");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  const free = await checkPortAvailable("127.0.0.1", port);
  assert.equal(free.available, true);
});

test("detectVlcExecutable finds existing candidate without hardcoded user path", () => {
  const found = detectVlcExecutable({
    platform: "win32",
    env: { "ProgramFiles(x86)": "C:\\Program Files (x86)" },
    existsSync: (p) => p === path.join("C:\\Program Files (x86)", "VideoLAN", "VLC", "vlc.exe"),
  });
  assert.equal(found, path.join("C:\\Program Files (x86)", "VideoLAN", "VLC", "vlc.exe"));
  assert.equal(detectVlcExecutable({ platform: "win32", env: {}, existsSync: () => false }), null);
});
