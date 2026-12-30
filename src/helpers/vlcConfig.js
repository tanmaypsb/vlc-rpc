const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

function isLoopbackHost(host) {
  return typeof host === "string" && LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

function generateHttpPassword() {
  return crypto.randomBytes(24).toString("base64url");
}

function defaultVlcRcPath(platform = process.platform, env = process.env, homedir = os.homedir()) {
  if (platform === "win32") {
    const appData = env.APPDATA || path.join(homedir, "AppData", "Roaming");
    return path.join(appData, "vlc", "vlcrc");
  }
  if (platform === "darwin") {
    return path.join(homedir, "Library", "Preferences", "org.videolan.vlc", "vlcrc");
  }
  const configHome = env.XDG_CONFIG_HOME || path.join(homedir, ".config");
  return path.join(configHome, "vlc", "vlcrc");
}

function setIniKey(content, key, value, section = "core") {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.length ? content.split(/\r?\n/) : [];
  const activePattern = new RegExp(`^\\s*${key}\\s*=`);
  const commentedPattern = new RegExp(`^\\s*#\\s*${key}\\s*=`);

  for (let i = 0; i < lines.length; i += 1) {
    if (activePattern.test(lines[i]) || commentedPattern.test(lines[i])) {
      lines[i] = `${key}=${value}`;
      return lines.join(eol);
    }
  }

  const sectionHeader = `[${section}]`;
  const sectionIdx = lines.findIndex((line) => line.trim() === sectionHeader);
  if (sectionIdx !== -1) {
    lines.splice(sectionIdx + 1, 0, `${key}=${value}`);
    return lines.join(eol);
  }

  if (lines.length && lines[lines.length - 1] !== "") lines.push("");
  lines.push(sectionHeader, `${key}=${value}`, "");
  return lines.join(eol);
}

function patchVlcRc(content, {
  host = "127.0.0.1",
  port = 8080,
  password,
  singleInstance = true,
} = {}) {
  if (!isLoopbackHost(host)) {
    throw new RangeError("VLC HTTP host must be a loopback address (127.0.0.1, localhost, or ::1)");
  }
  const numericPort = Number(port);
  if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
    throw new RangeError("VLC HTTP port must be an integer between 1 and 65535");
  }
  if (typeof password !== "string" || password.length < 16) {
    throw new RangeError("VLC HTTP password must be a string of at least 16 characters");
  }

  let updated = setIniKey(content, "extraintf", "http", "core");
  updated = setIniKey(updated, "http-host", host, "http");
  updated = setIniKey(updated, "http-port", String(numericPort), "http");
  updated = setIniKey(updated, "http-password", password, "http");
  if (singleInstance) {
    updated = setIniKey(updated, "one-instance", "1", "core");
    updated = setIniKey(updated, "one-instance-when-started-from-file", "1", "core");
  }
  return updated;
}

function applyVlcRcPatch({
  vlcrcPath,
  backupPath,
  host = "127.0.0.1",
  port = 8080,
  password,
  singleInstance = true,
} = {}) {
  if (!vlcrcPath) throw new TypeError("applyVlcRcPatch requires vlcrcPath");
  const existed = fs.existsSync(vlcrcPath);
  const original = existed ? fs.readFileSync(vlcrcPath, "utf8") : "";
  const updated = patchVlcRc(original, { host, port, password, singleInstance });
  const targetBackup = existed
    ? (backupPath || `${vlcrcPath}.vlc-rpc-backup-${Date.now()}`)
    : null;

  fs.mkdirSync(path.dirname(vlcrcPath), { recursive: true });
  if (targetBackup) {
    fs.writeFileSync(targetBackup, original, { mode: 0o600 });
  }
  fs.writeFileSync(vlcrcPath, updated, { mode: 0o600 });
  return { vlcrcPath, backupPath: targetBackup, existed };
}

function rollbackVlcRc({ vlcrcPath, backupPath }) {
  if (!vlcrcPath || !backupPath) throw new TypeError("rollbackVlcRc requires vlcrcPath and backupPath");
  if (!fs.existsSync(backupPath)) throw new Error("Backup file does not exist");
  fs.copyFileSync(backupPath, vlcrcPath);
  return { vlcrcPath, backupPath };
}

module.exports = {
  LOOPBACK_HOSTS,
  isLoopbackHost,
  generateHttpPassword,
  defaultVlcRcPath,
  setIniKey,
  patchVlcRc,
  applyVlcRcPatch,
  rollbackVlcRc,
};
