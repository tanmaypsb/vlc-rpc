const fs = require("node:fs");
const path = require("node:path");
const configLoader = require("../src/helpers/configLoader.js");
const {
  defaultVlcRcPath,
  isLoopbackHost,
  generateHttpPassword,
  applyVlcRcPatch,
  rollbackVlcRc,
} = require("../src/helpers/vlcConfig.js");

function parseArgs(argv) {
  const args = { mode: "dry-run", vlcrcPath: defaultVlcRcPath(), backupPath: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--apply") args.mode = "apply";
    else if (arg === "--status") args.mode = "status";
    else if (arg === "--dry-run") args.mode = "dry-run";
    else if (arg === "--rollback" && argv[i + 1]) {
      args.mode = "rollback";
      args.backupPath = argv[++i];
    } else if (arg === "--vlcrc" && argv[i + 1]) {
      args.vlcrcPath = argv[++i];
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = configLoader.getOrInit("config.js");
  if (!isLoopbackHost(config.vlc.address)) {
    throw new Error("Refusing non-loopback VLC HTTP address in config/config.js");
  }

  if (args.mode === "rollback") {
    const result = rollbackVlcRc({ vlcrcPath: args.vlcrcPath, backupPath: args.backupPath });
    console.log(`Restored ${result.vlcrcPath} from backup ${result.backupPath}`);
    return;
  }

  if (args.mode === "status") {
    const exists = fs.existsSync(args.vlcrcPath);
    const content = exists ? fs.readFileSync(args.vlcrcPath, "utf8") : "";
    const hasHttp = /^\s*extraintf\s*=\s*.*http/m.test(content);
    const hasHost = /^\s*http-host\s*=\s*(127\.0\.0\.1|localhost|::1)\s*$/m.test(content);
    const hasPort = new RegExp(`^\\s*http-port\\s*=\\s*${Number(config.vlc.port)}\\s*$`, "m").test(content);
    const hasPassword = /^\s*http-password\s*=\s*.+$/m.test(content);
    const singleInstance = /^\s*one-instance\s*=\s*1\s*$/m.test(content);
    console.log(JSON.stringify({
      vlcrcPath: args.vlcrcPath,
      exists,
      hasHttp,
      hasLoopbackHost: hasHost,
      hasMatchingPort: hasPort,
      hasPasswordConfigured: hasPassword,
      singleInstance,
    }, null, 2));
    return;
  }

  const password = config.vlc.password && config.vlc.password !== "passwordgoeshere"
    ? config.vlc.password
    : generateHttpPassword();

  if (args.mode === "dry-run") {
    console.log(JSON.stringify({
      mode: "dry-run",
      vlcrcPath: args.vlcrcPath,
      exists: fs.existsSync(args.vlcrcPath),
      configPath: path.resolve(configLoader.getConfigPath("config.js")),
      host: config.vlc.address,
      port: Number(config.vlc.port),
      passwordLength: password.length,
      singleInstance: true,
    }, null, 2));
    console.log("No files were modified. Re-run with --apply to back up and update vlcrc.");
    return;
  }

  const result = applyVlcRcPatch({
    vlcrcPath: args.vlcrcPath,
    host: config.vlc.address,
    port: Number(config.vlc.port),
    password,
    singleInstance: true,
  });
  console.log(`Updated ${result.vlcrcPath}`);
  if (result.backupPath) {
    console.log(`Backup saved to ${result.backupPath}`);
    console.log(`Rollback: node scripts/setup-vlc-http.js --rollback "${result.backupPath}"`);
  }
}

if (require.main === module) {
  main();
}
