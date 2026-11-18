// What Rovo shows for a row (#48). Given a url field, Rovo made up Bitbucket links for rows that had
// none, copying the pattern of rows that did. So Rovo gets no url at all: each cited row carries `link`,
// the exact text to show. A Markdown link when the row has an https page, inline code when it doesn't.
export function linkOf(id, url) {
  const text = String(id).replace(/[[\]`\\]/g, ''); // nothing that can end the link text or the code span
  const href = typeof url === 'string' && /^https:\/\/[^\s<>"\\]+$/.test(url) ? url.replace(/\(/g, '%28').replace(/\)/g, '%29') : null;
  return href ? `[${text}](${href})` : `\`${text}\``;
}

// Every plain object with a `cite` gets `link` from its id (or key) and url; `url` is removed everywhere.
export function withLinks(value) {
  if (Array.isArray(value)) return value.map(withLinks);
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const { url, ...rest } = value;
  const out = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, withLinks(v)]));
  const id = value.id ?? value.key;
  return 'cite' in value && id ? { ...out, link: linkOf(id, url) } : out;
}
