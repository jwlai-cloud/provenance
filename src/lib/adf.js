// Plain text of an Atlassian Document Format body: text nodes joined, paragraphs on new lines.
export function adfText(node) {
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return node.text ?? '';
  // Jira fills attrs.text with "@Name" when it stores a mention; without it, the account ID.
  if (node.type === 'mention') return node.attrs?.text || `@${node.attrs?.id ?? ''}`;
  const inner = (node.content ?? []).map(adfText).join('');
  return ['paragraph', 'heading', 'listItem'].includes(node.type) ? `${inner}\n` : inner;
}
