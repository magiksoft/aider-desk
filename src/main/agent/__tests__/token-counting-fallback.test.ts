import { describe, expect, it } from 'vitest';

import { estimateMessageTokens, truncateToolResult } from '../utils';

describe('UTF-8 token estimation', () => {
  it('uses rounded-up UTF-8 byte length divided by 4 and preserves attachment estimates', () => {
    expect(
      estimateMessageTokens([
        { role: 'user', content: '123456789' },
        { role: 'tool', content: [{ type: 'tool-result', output: { type: 'text', value: '1234' } }] },
        { role: 'user', content: [{ type: 'image', image: 'image-data' }] },
      ]),
    ).toBe(1004);
    expect(estimateMessageTokens([{ role: 'user', content: '' }])).toBe(0);
  });

  it('uses UTF-8 bytes rather than UTF-16 code units for multibyte text', () => {
    expect(estimateMessageTokens([{ role: 'user', content: '你好世界' }])).toBe(3);
    expect(estimateMessageTokens([{ role: 'user', content: '😀' }])).toBe(1);
    expect(estimateMessageTokens([{ role: 'user', content: '😀😀' }])).toBe(2);
  });

  it('preserves tool output within the token budget', async () => {
    await expect(truncateToolResult('123456789', 1000, 50, 3, false)).resolves.toBe('123456789');
  });

  it('uses the estimator for total, head, and tail token counts during truncation', async () => {
    const content = Array.from({ length: 10 }, () => '12345678').join('\n');

    const result = await truncateToolResult(content, 1000, 50, 4, false, 'truncated');

    expect(result).toBe('12345678\n\n... 8 lines omitted. truncated\n\n12345678');
  });
});
