const MAX_MESSAGE_LENGTH = 160;
const MAX_ENTRIES = 100;

const entries = [];

function sanitize(value) {
  if (typeof value !== 'string') return '[details omitted]';
  return value
    .replace(/(password|token|secret|authorization)\s*[:=]\s*(?:(?:Basic|Bearer)\s+)?[^\s,;]+/gi, '$1=[redacted]')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, MAX_MESSAGE_LENGTH);
}

module.exports = (...args) => {
  const message = args.map(sanitize).join(' ').slice(0, MAX_MESSAGE_LENGTH);
  entries.push({ time: Date.now(), message });
  if (entries.length > MAX_ENTRIES) entries.shift();
  console.log(message);
};

module.exports.getEntries = () => entries.map((entry) => ({ ...entry }));
