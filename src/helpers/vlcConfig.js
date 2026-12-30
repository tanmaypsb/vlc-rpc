const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

function isLoopbackHost(host) {
  return typeof host === "string" && LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

function generateHttpPassword() {
  return crypto.randomBytes(24).toString("base64url");
}

function detectVlcExecutable({
  platform = process.platform,
  env = process.env,
  existsSync = fs.existsSync,
} = {}) {
  let candidates = [];
  if (platform === "win32") {
    candidates = [
      env.ProgramFiles && path.join(env.ProgramFiles, "VideoLAN", "VLC", "vlc.exe"),
      env["ProgramFiles(x86)"] && path.join(env["ProgramFiles(x86)"], "VideoLAN", "VLC", "vlc.exe"),
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs", "VideoLAN", "VLC", "vlc.exe"),
      "C:\\Program Files\\VideoLAN\\VLC\\vlc.exe",
      "C:\\Program Files (x86)\\VideoLAN\\VLC\\vlc.exe",
    ];
  } else if (platform === "darwin") {
    candidates = ["/Applications/VLC.app/Contents/MacOS/VLC"];
  } else {
    candidates = [
      "/usr/bin/vlc",
      "/var/lib/flatpak/app/org.videolan.VLC/x86_64/stable/active/export/bin/org.videolan.VLC",
    ];
  }
  return candidates.find((p) => p && existsSync(p)) || null;
}

function checkPortAvailable(host, port) {
  return new Promise((resolve) => {
    if (!isLoopbackHost(host)) {
      resolve({ available: false, reason: "non-loopback-host" });
      return;
    }
    const numericPort = Number(port);
    if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
      resolve({ available: false, reason: "invalid-port" });
      return;
    }
    const server = net.createServer();
    server.unref();
    server.once("error", (error) => {
      resolve({
        available: false,
        reason: error && error.code === "EADDRINUSE" ? "in-use" : "bind-error",
      });
    });
    server.listen({ host, port: numericPort, exclusive: true }, () => {
      server.close(() => resolve({ available: true, reason: null }));
    });
  });
}

function readIniKey(content, key) {
  const lines = content.length ? content.split(/\r?\n/) : [];
  const activePattern = new RegExp(`^\\s*${key}\\s*=(.*)$`);
  for (const line of lines) {
    const match = activePattern.exec(line);
    if (match) return { found: true, value: match[1] };
  }
  return { found: false, value: null };
}

function removeIniKey(content, key) {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.length ? content.split(/\r?\n/) : [];
  const activePattern = new RegExp(`^\\s*${key}\\s*=`);
  return lines.filter((line) => !activePattern.test(line)).join(eol);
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

  const active = lines.findIndex(line => activePattern.test(line));
  const index = active === -1 ? lines.findIndex(line => commentedPattern.test(line)) : active;
  if (index !== -1) {
    lines[index] = `${key}=${value}`;
    return lines.join(eol);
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

  if (/[\r\n\0]/.test(password)) throw new RangeError("Invalid VLC HTTP password");
  const interfaces = (readIniKey(content, "extraintf").value || "").split(":").filter(Boolean);
  if (!interfaces.includes("http")) interfaces.push("http");
  let updated = setIniKey(content, "extraintf", interfaces.join(":"), "core");
  updated = setIniKey(updated, "http-host", host, "http");
  updated = setIniKey(updated, "http-port", String(numericPort), "http");
  updated = setIniKey(updated, "http-password", password, "http");
  if (singleInstance) {
    updated = setIniKey(updated, "one-instance", "1", "core");
    updated = setIniKey(updated, "one-instance-when-started-from-file", "1", "core");
  }
  return updated;
}

const MANAGED_KEYS = [
  { key: "extraintf", section: "core" },
  { key: "http-host", section: "http" },
  { key: "http-port", section: "http" },
  { key: "http-password", section: "http" },
  { key: "one-instance", section: "core" },
  { key: "one-instance-when-started-from-file", section: "core" },
];

function applyVlcRcPatch({
  vlcrcPath,
  backupPath,
  manifestPath,
  host = "127.0.0.1",
  port = 8080,
  password,
  singleInstance = true,
} = {}) {
  if (!vlcrcPath) throw new TypeError("applyVlcRcPatch requires vlcrcPath");
  const existed = fs.existsSync(vlcrcPath);
  const original = existed ? fs.readFileSync(vlcrcPath, "utf8") : "";
  const updated = patchVlcRc(original, { host, port, password, singleInstance });
  const prior = manifestPath && fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : null;
  if (prior && (prior.vlcrcPath !== vlcrcPath || !Array.isArray(prior.entries))) {
    throw new Error("VLC restore manifest belongs to another configuration");
  }
  if (prior && original === updated) {
    return { vlcrcPath, backupPath: prior.backupPath, manifestPath, existed };
  }
  const targetBackup = existed
    ? (backupPath || `${vlcrcPath}.vlc-rpc-backup-${Date.now()}`)
    : null;

  const keys = singleInstance ? MANAGED_KEYS : MANAGED_KEYS.slice(0, 4);
  const manifest = {
    version: 1,
    appliedAt: new Date().toISOString(),
    vlcrcPath,
    backupPath: targetBackup,
    entries: keys.map(({ key, section }) => {
      const current = readIniKey(original, key);
      const old = prior?.entries.find(entry => entry.key === key);
      return {
        key, section,
        previous: old && current.value === old.appliedValue ? old.previous : current,
        appliedValue: readIniKey(updated, key).value,
      };
    }),
  };

  fs.mkdirSync(path.dirname(vlcrcPath), { recursive: true });
  if (targetBackup) {
    fs.writeFileSync(targetBackup, original, { mode: 0o600, flag: "wx" });
  }
  const pending = manifestPath && `${manifestPath}.${process.pid}.tmp`;
  if (pending) {
    fs.mkdirSync(path.dirname(pending), { recursive: true });
    fs.writeFileSync(pending, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  }
  try {
    fs.writeFileSync(vlcrcPath, updated, { mode: 0o600 });
    if (pending) fs.renameSync(pending, manifestPath);
  } catch (error) {
    if (existed) fs.copyFileSync(targetBackup, vlcrcPath);
    else fs.rmSync(vlcrcPath, { force: true });
    if (pending) fs.rmSync(pending, { force: true });
    throw error;
  }
  return { vlcrcPath, backupPath: targetBackup, manifestPath: manifestPath || null, existed };
}

function restoreVlcRcSettings({ vlcrcPath, manifestPath }) {
  if (!vlcrcPath || !manifestPath) {
    throw new TypeError("restoreVlcRcSettings requires vlcrcPath and manifestPath");
  }
  if (!fs.existsSync(vlcrcPath) || !fs.existsSync(manifestPath)) {
    return { restoredKeys: [], skippedKeys: [], missing: true };
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.vlcrcPath !== vlcrcPath || !Array.isArray(manifest.entries)) {
    throw new Error("Invalid VLC restore manifest");
  }
  let content = fs.readFileSync(vlcrcPath, "utf8");
  const restoredKeys = [];
  const skippedKeys = [];

  for (const entry of manifest.entries) {
    if (!MANAGED_KEYS.some(item => item.key === entry.key && item.section === entry.section)) {
      throw new Error("Invalid VLC restore key");
    }
    const current = readIniKey(content, entry.key);
    // Only touch keys whose value still matches what vlc-rpc wrote.
    if (!current.found || current.value !== entry.appliedValue) {
      skippedKeys.push(entry.key);
      continue;
    }
    if (entry.previous && entry.previous.found) {
      content = setIniKey(content, entry.key, entry.previous.value, entry.section || "core");
    } else {
      content = removeIniKey(content, entry.key);
    }
    restoredKeys.push(entry.key);
  }

  if (restoredKeys.length > 0) {
    fs.writeFileSync(vlcrcPath, content, { mode: 0o600 });
  }
  fs.unlinkSync(manifestPath);
  return { restoredKeys, skippedKeys, missing: false };
}

function rollbackVlcRc({ vlcrcPath, backupPath, manifestPath }) {
  if (!vlcrcPath || !backupPath) throw new TypeError("rollbackVlcRc requires vlcrcPath and backupPath");
  if (!fs.existsSync(backupPath)) throw new Error("Backup file does not exist");
  const manifest = manifestPath && fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : null;
  fs.copyFileSync(backupPath, vlcrcPath);
  if (manifest?.vlcrcPath === vlcrcPath) fs.unlinkSync(manifestPath);
  return { vlcrcPath, backupPath };
}

module.exports = {
  LOOPBACK_HOSTS,
  isLoopbackHost,
  generateHttpPassword,
  detectVlcExecutable,
  checkPortAvailable,
  defaultVlcRcPath,
  readIniKey,
  setIniKey,
  removeIniKey,
  patchVlcRc,
  applyVlcRcPatch,
  restoreVlcRcSettings,
  rollbackVlcRc,
};
