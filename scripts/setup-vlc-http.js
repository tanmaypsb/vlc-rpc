const fs = require("node:fs");
const path = require("node:path");
const configLoader = require("../src/helpers/configLoader.js");
const {
  defaultVlcRcPath,
  detectVlcExecutable,
  checkPortAvailable,
  isLoopbackHost,
  applyVlcRcPatch,
  restoreVlcRcSettings,
  rollbackVlcRc,
} = require("../src/helpers/vlcConfig.js");

function parseArgs(argv) {
  const args = {
    mode: "dry-run",
    vlcrcPath: defaultVlcRcPath(),
    backupPath: null,
    manifestPath: path.join(configLoader.getConfigDir(), "vlc-patch-manifest.json"),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--apply") args.mode = "apply";
    else if (arg === "--init") args.mode = "init";
    else if (arg === "--status") args.mode = "status";
    else if (arg === "--dry-run") args.mode = "dry-run";
    else if (arg === "--restore") args.mode = "restore";
    else if (arg === "--detect-vlc") args.mode = "detect-vlc";
    else if (arg === "--check-port") args.mode = "check-port";
    else if (arg === "--manifest" && argv[i + 1]) args.manifestPath = argv[++i];
    else if (arg === "--rollback" && argv[i + 1]) {
      args.mode = "rollback";
      args.backupPath = argv[++i];
    } else if (arg === "--vlcrc" && argv[i + 1]) {
      args.vlcrcPath = argv[++i];
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.mode === "detect-vlc") {
    const vlcPath = detectVlcExecutable();
    console.log(JSON.stringify({ found: Boolean(vlcPath), vlcPath }, null, 2));
    return;
  }

  if (args.mode === "rollback") {
    const result = rollbackVlcRc(args);
    console.log(`Restored ${result.vlcrcPath} from backup ${result.backupPath}`);
    return;
  }

  if (args.mode === "restore") {
    const result = restoreVlcRcSettings({ vlcrcPath: args.vlcrcPath, manifestPath: args.manifestPath });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  let config;
  try {
    config = configLoader.getOrInit("config.js");
  } catch {
    throw new Error("Cannot initialize RPC configuration");
  }
  if (args.mode === "init") return;
  if (!isLoopbackHost(config.vlc.address)) {
    throw new Error("Refusing non-loopback VLC HTTP address in config/config.js");
  }

  if (args.mode === "check-port") {
    const result = await checkPortAvailable(config.vlc.address, Number(config.vlc.port));
    console.log(JSON.stringify({ host: config.vlc.address, port: Number(config.vlc.port), ...result }, null, 2));
    if (!result.available) process.exitCode = 2;
    return;
  }

  if (args.mode === "status") {
    const exists = fs.existsSync(args.vlcrcPath);
    const content = exists ? fs.readFileSync(args.vlcrcPath, "utf8") : "";
    const hasHttp = /^\s*extraintf\s*=\s*.*http/m.test(content);
    const hasHost = /^\s*http-host\s*=\s*(127\.0\.0\.1|localhost|::1)\s*$/m.test(content);
    const hasPort = new RegExp(`^\\s*http-port\\s*=\\s*${Number(config.vlc.port)}\\s*$`, "m").test(content);
    const configured = /^\s*http-password\s*=(.+)$/m.exec(content);
    const singleInstance = /^\s*one-instance\s*=\s*1\s*$/m.test(content);
    console.log(JSON.stringify({
      vlcrcPath: args.vlcrcPath,
      exists,
      hasHttp,
      hasLoopbackHost: hasHost,
      hasMatchingPort: hasPort,
      hasPasswordConfigured: Boolean(configured),
      hasMatchingPassword: Boolean(configured && configured[1] === config.vlc.password),
      singleInstance,
    }, null, 2));
    return;
  }

  const password = config.vlc.password;

  if (args.mode === "dry-run") {
    console.log(JSON.stringify({
      mode: "dry-run",
      vlcrcPath: args.vlcrcPath,
      exists: fs.existsSync(args.vlcrcPath),
      configPath: path.resolve(configLoader.getConfigPath("config.js")),
      host: config.vlc.address,
      port: Number(config.vlc.port),
      passwordConfigured: Boolean(password && password !== "passwordgoeshere"),
      singleInstance: true,
    }, null, 2));
    console.log("VLC settings are unchanged. Re-run with --apply to back up and update vlcrc.");
    return;
  }

  if (!password || password === "passwordgoeshere") {
    throw new Error("Set a private VLC password in the RPC configuration before applying.");
  }
  const portStatus = await checkPortAvailable(config.vlc.address, Number(config.vlc.port));
  if (!portStatus.available) {
    throw new Error(`Port ${config.vlc.address}:${config.vlc.port} is not available (${portStatus.reason})`);
  }

  const result = applyVlcRcPatch({
    vlcrcPath: args.vlcrcPath,
    manifestPath: args.manifestPath,
    host: config.vlc.address,
    port: Number(config.vlc.port),
    password,
    singleInstance: true,
  });
  console.log(`Updated ${result.vlcrcPath}`);
  if (result.backupPath) {
    console.log(`Backup saved to ${result.backupPath}`);
    console.log(`Rollback: scripts/setup-vlc-http.js --rollback "${result.backupPath}"`);
  }
  if (result.manifestPath) {
    console.log(`Selective restore: scripts/setup-vlc-http.js --restore --manifest "${result.manifestPath}"`);
  }
}

if (require.main === module) {
  void main().catch((err) => {
    console.error(err.code || (err instanceof SyntaxError ? "Invalid configuration syntax" : err.message));
    process.exit(1);
  });
}
