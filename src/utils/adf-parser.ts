/**
 * Atlassian Document Format (ADF) Parser
 * Converts ADF JSON structures to plain text
 *
 * ADF is the rich text format used by Jira API v3 for description, comments, and other text fields
 */

/**
 * Converts Atlassian Document Format (ADF) to plain text
 * @param adf - The ADF content (can be string, object, or null/undefined)
 * @returns Plain text representation
 */
export function adfToPlainText(adf: unknown): string {
  if (!adf) return '';

  // If it's already a string, return it
  if (typeof adf === 'string') return adf;

  // If it's not an object, convert to string
  if (typeof adf !== 'object') return String(adf);

  const doc = adf as Record<string, unknown>;

  // Handle ADF document structure
  if (doc.type === 'doc' && Array.isArray(doc.content)) {
    return extractTextFromAdfNodes(doc.content);
  }

  // If it has content array but no type, try to extract from it
  if (Array.isArray(doc.content)) {
    return extractTextFromAdfNodes(doc.content);
  }

  // Fallback: try to stringify and check for [object Object]
  const stringified = String(adf);
  if (stringified === '[object Object]') {
    // Try JSON stringify as last resort for debugging
    try {
      return JSON.stringify(adf, null, 2);
    } catch {
      return '';
    }
  }

  return stringified;
}

/**
 * Recursively extracts text from ADF content nodes
 * @param nodes - Array of ADF content nodes
 * @returns Plain text extracted from nodes
 */
export function extractTextFromAdfNodes(nodes: unknown[]): string {
  const textParts: string[] = [];

  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;

    const n = node as Record<string, unknown>;

    // Direct text node
    if (n.type === 'text' && typeof n.text === 'string') {
      textParts.push(n.text);
      continue;
    }

    // Handle different block types
    switch (n.type) {
      case 'paragraph':
      case 'heading':
      case 'blockquote':
        if (Array.isArray(n.content)) {
          const blockText = extractTextFromAdfNodes(n.content);
          if (blockText) textParts.push(blockText);
        }
        textParts.push('\n');
        break;

      case 'bulletList':
      case 'orderedList':
        if (Array.isArray(n.content)) {
          for (const item of n.content) {
            const itemNode = item as Record<string, unknown>;
            if (itemNode.type === 'listItem' && Array.isArray(itemNode.content)) {
              const itemText = extractTextFromAdfNodes(itemNode.content);
              if (itemText) textParts.push(`• ${itemText.trim()}\n`);
            }
          }
        }
        break;

      case 'codeBlock':
        if (Array.isArray(n.content)) {
          const codeText = extractTextFromAdfNodes(n.content);
          if (codeText) textParts.push(`\`\`\`\n${codeText}\n\`\`\`\n`);
        }
        break;

      case 'hardBreak':
        textParts.push('\n');
        break;

      case 'mention':
        if (typeof n.attrs === 'object' && n.attrs !== null) {
          const attrs = n.attrs as Record<string, unknown>;
          textParts.push(`@${attrs.text || attrs.id || 'user'}`);
        }
        break;

      case 'emoji':
        if (typeof n.attrs === 'object' && n.attrs !== null) {
          const attrs = n.attrs as Record<string, unknown>;
          textParts.push(String(attrs.shortName || attrs.text || ''));
        }
        break;

      case 'inlineCard':
      case 'blockCard':
        if (typeof n.attrs === 'object' && n.attrs !== null) {
          const attrs = n.attrs as Record<string, unknown>;
          textParts.push(String(attrs.url || ''));
        }
        break;

      case 'mediaGroup':
      case 'mediaSingle':
        textParts.push('[media]');
        break;

      case 'table':
        if (Array.isArray(n.content)) {
          for (const row of n.content) {
            const rowNode = row as Record<string, unknown>;
            if (Array.isArray(rowNode.content)) {
              const cells: string[] = [];
              for (const cell of rowNode.content) {
                const cellNode = cell as Record<string, unknown>;
                if (Array.isArray(cellNode.content)) {
                  cells.push(extractTextFromAdfNodes(cellNode.content).trim());
                }
              }
              textParts.push(cells.join(' | ') + '\n');
            }
          }
        }
        break;

      default:
        // Generic handling for unknown types with content
        if (Array.isArray(n.content)) {
          textParts.push(extractTextFromAdfNodes(n.content));
        }
    }
  }

  return textParts.join('').replace(/\n{3,}/g, '\n\n').trim();
}
