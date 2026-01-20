import { describe, it, expect } from 'vitest';
import { adfToPlainText, extractTextFromAdfNodes } from '../../src/utils/adf-parser.js';

describe('adfToPlainText', () => {
  it('returns empty string for null/undefined', () => {
    expect(adfToPlainText(null)).toBe('');
    expect(adfToPlainText(undefined)).toBe('');
  });

  it('returns the string if already a string', () => {
    expect(adfToPlainText('Hello World')).toBe('Hello World');
  });

  it('converts numbers to string', () => {
    expect(adfToPlainText(123)).toBe('123');
  });

  it('parses simple ADF document with paragraph', () => {
    const adf = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Hello World' }
          ]
        }
      ]
    };
    expect(adfToPlainText(adf)).toBe('Hello World');
  });

  it('parses ADF with multiple paragraphs', () => {
    const adf = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'First paragraph' }]
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Second paragraph' }]
        }
      ]
    };
    expect(adfToPlainText(adf)).toBe('First paragraph\nSecond paragraph');
  });

  it('parses ADF with bullet list', () => {
    const adf = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Item 1' }] }
              ]
            },
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Item 2' }] }
              ]
            }
          ]
        }
      ]
    };
    const result = adfToPlainText(adf);
    expect(result).toContain('Item 1');
    expect(result).toContain('Item 2');
  });

  it('parses ADF with code block', () => {
    const adf = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'javascript' },
          content: [{ type: 'text', text: 'const x = 1;' }]
        }
      ]
    };
    const result = adfToPlainText(adf);
    expect(result).toContain('const x = 1;');
    expect(result).toContain('```');
  });

  it('parses ADF with mentions', () => {
    const adf = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Hello ' },
            { type: 'mention', attrs: { text: 'John Doe', id: '123' } }
          ]
        }
      ]
    };
    const result = adfToPlainText(adf);
    expect(result).toContain('@John Doe');
  });

  it('handles empty ADF document', () => {
    const adf = {
      type: 'doc',
      version: 1,
      content: []
    };
    expect(adfToPlainText(adf)).toBe('');
  });

  it('handles ADF with heading', () => {
    const adf = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'My Heading' }]
        }
      ]
    };
    expect(adfToPlainText(adf)).toBe('My Heading');
  });

  it('handles ADF with hardBreak', () => {
    const adf = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Line 1' },
            { type: 'hardBreak' },
            { type: 'text', text: 'Line 2' }
          ]
        }
      ]
    };
    const result = adfToPlainText(adf);
    expect(result).toContain('Line 1');
    expect(result).toContain('Line 2');
  });

  it('handles [object Object] fallback with JSON', () => {
    // This tests the fallback when we get an unknown object structure
    const unknownObj = { someKey: 'someValue' };
    const result = adfToPlainText(unknownObj);
    // Should either return the JSON or handle it gracefully
    expect(result).toBeTruthy();
  });
});

describe('extractTextFromAdfNodes', () => {
  it('extracts text from simple text nodes', () => {
    const nodes = [
      { type: 'text', text: 'Hello' },
      { type: 'text', text: ' World' }
    ];
    expect(extractTextFromAdfNodes(nodes)).toBe('Hello World');
  });

  it('handles media nodes', () => {
    const nodes = [
      { type: 'mediaSingle', content: [] }
    ];
    expect(extractTextFromAdfNodes(nodes)).toBe('[media]');
  });

  it('handles inline cards with URLs', () => {
    const nodes = [
      { type: 'inlineCard', attrs: { url: 'https://example.com' } }
    ];
    expect(extractTextFromAdfNodes(nodes)).toBe('https://example.com');
  });

  it('handles table nodes', () => {
    const nodes = [
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableCell',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cell 1' }] }]
              },
              {
                type: 'tableCell',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cell 2' }] }]
              }
            ]
          }
        ]
      }
    ];
    const result = extractTextFromAdfNodes(nodes);
    expect(result).toContain('Cell 1');
    expect(result).toContain('Cell 2');
  });
});
