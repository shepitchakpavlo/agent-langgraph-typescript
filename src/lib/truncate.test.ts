import { describe, it, expect } from 'vitest';
import { truncate } from './truncate';

describe('truncate', () => {
  it('returns short text untouched', () => {
    expect(truncate('short', 100, 'test')).toBe('short');
  });

  it('cuts long text and marks the omission', () => {
    const out = truncate('x'.repeat(50), 10, 'test');
    expect(out.startsWith('x'.repeat(10))).toBe(true);
    expect(out).toContain('truncated: 40 of 50 chars omitted');
  });
});
