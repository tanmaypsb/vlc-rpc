const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { acquireInstanceLock } = require("../src/helpers/instanceLock");
const {
  isLoopbackHost,
  generateHttpPassword,
  patchVlcRc,
  applyVlcRcPatch,
  rollbackVlcRc,
} = require("../src/helpers/vlcConfig");
const defaultConfig = require("../src/helpers/configs/default_config");

test("default config reflects detached loopback background operation", () => {
  assert.equal(defaultConfig.rpc.detached, true);
  assert.equal(defaultConfig.rpc.offlineArtwork, true);
  assert.equal(defaultConfig.rpc.showStopped, false);
  assert.equal(defaultConfig.rpc.largeImageText, "");
  assert.equal(defaultConfig.vlc.address, "127.0.0.1");
  assert.equal(defaultConfig.vlc.password, "");
});

test("single-instance lock prevents duplicates and recovers from stale lockfiles", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vlc-rpc-lock-"));
  const lockPath = path.join(dir, "nested", ".vlc-rpc.lock");
  try {
    const first = acquireInstanceLock({ lockPath, pid: 1001, aliveCheck: (p) => p === 1001 });
    assert.equal(first.acquired, true);

    const dup = acquireInstanceLock({ lockPath, pid: 2002, aliveCheck: (p) => p === 1001 });
    assert.equal(dup.acquired, false);
    assert.equal(dup.ownerPid, 1001);

    // Stale PID lockfile is recovered cleanly.
    const recovered = acquireInstanceLock({ lockPath, pid: 3003, aliveCheck: () => false });
    assert.equal(recovered.acquired, true);
    assert.equal(recovered.ownerPid, 3003);

    // First owner's late release must not delete the new owner's lockfile.
    first.release();
    assert.equal(fs.existsSync(lockPath), true);

    recovered.release();
    assert.equal(fs.existsSync(lockPath), false);
    recovered.release(); // idempotent
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("vlcConfig validates loopback host and patches, backs up, and rolls back vlcrc", () => {
  assert.equal(isLoopbackHost("127.0.0.1"), true);
  assert.equal(isLoopbackHost("localhost"), true);
  assert.equal(isLoopbackHost("::1"), true);
  assert.equal(isLoopbackHost("0.0.0.0"), false);
  assert.equal(isLoopbackHost("192.168.1.5"), false);

  const password = generateHttpPassword();
  assert.ok(password.length >= 24);
  assert.throws(() => patchVlcRc("", { host: "0.0.0.0", port: 8080, password }), /loopback/);
  assert.throws(() => patchVlcRc("", { host: "127.0.0.1", port: 8080, password: "short" }), /16/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vlc-rpc-vlcrc-"));
  const vlcrcPath = path.join(dir, "vlcrc");
  const original = "[core]\n#extraintf=\n[http]\n#http-password=\n";
  try {
    fs.writeFileSync(vlcrcPath, original, "utf8");
    const result = applyVlcRcPatch({
      vlcrcPath,
      host: "127.0.0.1",
      port: 8080,
      password,
      singleInstance: true,
    });
    assert.ok(result.backupPath);
    const updated = fs.readFileSync(vlcrcPath, "utf8");
    assert.ok(updated.includes("extraintf=http"));
    assert.ok(updated.includes("http-host=127.0.0.1"));
    assert.ok(updated.includes("http-port=8080"));
    assert.ok(updated.includes(`http-password=${password}`));
    assert.ok(updated.includes("one-instance=1"));
    assert.ok(updated.includes("one-instance-when-started-from-file=1"));

    rollbackVlcRc({ vlcrcPath, backupPath: result.backupPath });
    assert.equal(fs.readFileSync(vlcrcPath, "utf8"), original);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("configLoader creates missing config directory and generates unique password", () => {
  const loaderPath = require.resolve("../src/helpers/configLoader");
  const configDir = path.join(__dirname, "..", "config");
  const configPath = path.join(configDir, "config.js");
  const existed = fs.existsSync(configPath);
  const original = existed ? fs.readFileSync(configPath, "utf8") : null;
  const loader = require(loaderPath);
  const tempPath = path.join(os.tmpdir(), `vlc-rpc-cfg-${Date.now()}`, "config.js");
  const origGetConfigPath = loader.getConfigPath;
  loader.getConfigPath = () => tempPath;
  try {
    const loaded = loader.getOrInit("config.js");
    assert.ok(fs.existsSync(tempPath));
    assert.ok(typeof loaded.vlc.password === "string" && loaded.vlc.password.length >= 24);
    assert.notEqual(loaded.vlc.password, "passwordgoeshere");
    assert.equal(loaded.rpc.detached, true);
    assert.equal(loaded.rpc.offlineArtwork, true);
    assert.equal(loaded.vlc.address, "127.0.0.1");
  } finally {
    loader.getConfigPath = origGetConfigPath;
    fs.rmSync(path.dirname(tempPath), { recursive: true, force: true });
    if (existed) fs.writeFileSync(configPath, original, "utf8");
  }
});
