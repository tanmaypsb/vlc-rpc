const fs = require("node:fs");
const path = require("node:path");

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error && error.code === "EPERM";
  }
}

function readLockPid(lockPath) {
  try {
    const raw = fs.readFileSync(lockPath, "utf8").trim();
    const parsed = JSON.parse(raw);
    return Number.isInteger(parsed && parsed.pid) ? parsed.pid : null;
  } catch {
    return null;
  }
}

function acquireInstanceLock({
  lockPath,
  pid = process.pid,
  aliveCheck = isProcessAlive,
} = {}) {
  if (!lockPath || typeof lockPath !== "string") {
    throw new TypeError("acquireInstanceLock requires a lockPath string");
  }
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });

  const tryCreate = () => {
    const fd = fs.openSync(lockPath, "wx", 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify({ pid, startedAt: new Date().toISOString() }) + "\n", "utf8");
    } finally {
      fs.closeSync(fd);
    }
  };

  try {
    tryCreate();
  } catch (error) {
    if (!error || error.code !== "EEXIST") throw error;
    const existingPid = readLockPid(lockPath);
    if (existingPid !== null && existingPid !== pid && aliveCheck(existingPid)) {
      return { acquired: false, ownerPid: existingPid, release() {} };
    }
    // Stale or unreadable lockfile: remove and retry once atomically.
    try {
      fs.unlinkSync(lockPath);
    } catch (unlinkError) {
      if (!unlinkError || unlinkError.code !== "ENOENT") throw unlinkError;
    }
    try {
      tryCreate();
    } catch (retryError) {
      if (retryError && retryError.code === "EEXIST") {
        return { acquired: false, ownerPid: readLockPid(lockPath), release() {} };
      }
      throw retryError;
    }
  }

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      const currentPid = readLockPid(lockPath);
      if (currentPid === pid) fs.unlinkSync(lockPath);
    } catch {}
  };

  return { acquired: true, ownerPid: pid, release };
}

module.exports = { acquireInstanceLock, isProcessAlive };
