const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

test("launchers use their own directory and detect dependency installation failures", () => {
  const shell = fs.readFileSync(path.join(root, "start.sh"), "utf8");
  const batch = fs.readFileSync(path.join(root, "start.bat"), "utf8");
  assert.ok(shell.includes('cd "$DIR"'));
  assert.ok(!shell.includes("$SDIR"));
  assert.ok(shell.includes("if ! npm ci --omit=dev"));
  assert.ok(shell.includes("attempting to use npm..."));
  assert.ok(!shell.includes("`npm`"));
  assert.ok(batch.includes('cd /d "%~dp0"'));
  assert.ok(batch.includes("CALL npm ci --omit=dev"));
  assert.ok(batch.toLowerCase().includes("if errorlevel 1"));
});

test("logger strips credential strings, omits structured playback data, and bounds messages", () => {
  const loggerPath = require.resolve("../src/helpers/lager");
  delete require.cache[loggerPath];
  const logger = require(loggerPath);
  const originalLog = console.log;
  console.log = () => {};
  try {
    logger("password=fixture-secret", "Authorization: Basic fixture-auth", { title: "private media" }, "x".repeat(300));
    const entry = logger.getEntries().at(-1);
    assert.ok(!entry.message.includes("fixture-secret"));
    assert.ok(!entry.message.includes("fixture-auth"));
    assert.ok(!entry.message.includes("private media"));
    assert.ok(entry.message.length <= 160);
    assert.ok(entry.message.includes("[redacted]"));
  } finally {
    console.log = originalLog;
    delete require.cache[loggerPath];
  }
});

test("offline artwork mode short-circuits all providers", async () => {
  const formatter = require("../src/rpc/format");
  assert.deepEqual(await formatter.resolveMediaLinks({ artist: "Fixture", title: "Fixture" }), {});
});

test("launcher retains executable permission and package entry is valid", () => {
  if (process.platform !== "win32") {
    assert.ok(fs.statSync(path.join(root, "start.sh")).mode & 0o111);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(manifest.main, "src/app.js");
  assert.equal(manifest.scripts.test, "node --test");
  assert.ok(fs.existsSync(path.join(root, manifest.main)));
});
