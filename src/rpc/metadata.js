const VIDEO_EXTENSION_RE = /\.(mkv|mp4|avi|mov|wmv|flv|webm|m4v|mpg|mpeg|ts|m2ts|ogv|vob)$/i;
const AUDIO_EXTENSION_RE = /\.(mp3|flac|wav|ogg|opus|m4a|aac|wma|alac|aiff)$/i;

const RELEASE_TAG_RE = new RegExp(
  "(?:^|[\\s._\\-])(?:" +
    [
      "2160p", "1080p", "720p", "576p", "480p", "4k", "uhd",
      "hdr10\\+?", "hdr", "dv", "dolby[\\s._-]*vision", "sdr",
      "bluray", "blu-ray", "bdrip", "brrip", "remux",
      "web-?dl", "web-?rip", "hdtv", "dvdrip", "dvdscr", "hdrip", "camrip",
      "x264", "x265", "h\\.?264", "h\\.?265", "hevc", "avc", "av1", "xvid", "divx",
      "aac", "ac3", "eac3", "ddp\\d*(?:\\.\\d)?", "dd\\d*(?:\\.\\d)?", "dts(?:-hd)?",
      "truehd", "atmos", "flac", "opus", "mp3",
      "dual[\\s._-]*audio", "multi[\\s._-]*audio", "multi",
      "10bit", "8bit", "org", "proper", "repack", "internal",
      "extended", "unrated", "directors?[\\s._-]*cut", "remastered",
      "imax", "yts", "rarbg", "evo", "nf", "amzn", "dsnp", "hmax", "atvp",
    ].join("|") +
    ")(?:$|[\\s._\\-])",
  "i"
);

const BRACKETED_TAG_RE = /\[[^\]]*\]/g;
const PAREN_NON_YEAR_TAG_RE = /\((?!\d{4}\))[^)]*(?:1080p|720p|2160p|480p|4k|bluray|web-?dl|web-?rip|x264|x265|h\.?264|h\.?265|hevc|dual\s*audio|multi|aac|ac3|dts|hdr|uhd|10bit|extended|unrated|remastered|repack|proper|org)[^)]*\)/gi;

function sanitizeText(value, fallback = "") {
  if (typeof value !== "string") return fallback;
  const cleaned = value
    .replace(/(password|token|secret|authorization)\s*[:=]\s*(?:(?:Basic|Bearer)\s+)?[^\s,;]+/gi, "$1=[redacted]")
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

function basenameOnly(raw) {
  if (typeof raw !== "string") return "";
  let value = raw.trim();
  if (!value) return "";

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      value = decodeURIComponent(parsed.pathname || "");
    } catch {
      value = value.split(/[?#]/, 1)[0];
    }
  } else {
    value = value.split(/[?#]/, 1)[0];
  }

  const normalized = value.split(/[?#]/, 1)[0].replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  const base = idx >= 0 ? normalized.slice(idx + 1) : normalized;
  return sanitizeText(base, "");
}

function stripExtension(name, pattern) {
  return name.replace(pattern, "");
}

function normalizeSeparators(name) {
  return name
    .replace(/[._]+/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+/g, " ")
    .replace(/[\s\-.,]+$/, "")
    .trim();
}

function cleanVideoTitle(rawFilename, fallback = "Video") {
  const base = basenameOnly(rawFilename);
  if (!base) return fallback;

  let name = stripExtension(base, VIDEO_EXTENSION_RE);
  name = name.replace(BRACKETED_TAG_RE, " ");
  name = name.replace(PAREN_NON_YEAR_TAG_RE, " ");

  const tagMatch = RELEASE_TAG_RE.exec(name);
  if (tagMatch && tagMatch.index > 0) {
    const candidate = name.slice(0, tagMatch.index);
    if (normalizeSeparators(candidate).length > 0) {
      name = candidate;
    }
  }

  const cleaned = normalizeSeparators(name);
  return cleaned || fallback;
}

function cleanAudioFallbackTitle(rawFilename, fallback = "Playing something..") {
  const base = basenameOnly(rawFilename);
  if (!base) return fallback;
  const cleaned = normalizeSeparators(stripExtension(base, AUDIO_EXTENSION_RE));
  return cleaned || fallback;
}

function parseTvEpisode(rawFilename) {
  const base = basenameOnly(rawFilename);
  if (!base) return null;
  const stripped = stripExtension(base, VIDEO_EXTENSION_RE);

  const match =
    stripped.match(/[\s._\-]*S(\d{1,2})[\s._\-]*E(\d{1,3})\b/i) ||
    stripped.match(/[\s._\-]*(\d{1,2})x(\d{1,3})\b/i) ||
    stripped.match(/[\s._\-]*(?:EP?|Episode)[\s._\-]*(\d{1,3})\b/i);
  if (!match) return null;

  let season;
  let episode;
  if (match.length === 3) {
    season = parseInt(match[1], 10);
    episode = parseInt(match[2], 10);
  } else {
    episode = parseInt(match[1], 10);
  }

  const rawShow = stripped.slice(0, match.index);
  const showName = cleanVideoTitle(rawShow, "");
  return {
    showName,
    season: Number.isInteger(season) ? season : undefined,
    episode: Number.isInteger(episode) ? episode : undefined,
  };
}

function safeHostLabel(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return "Video";
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname ? sanitizeText(parsed.hostname, "Video") : "Video";
  } catch {
    return "Video";
  }
}

module.exports = {
  sanitizeText,
  basenameOnly,
  cleanVideoTitle,
  cleanAudioFallbackTitle,
  parseTvEpisode,
  safeHostLabel,
};
