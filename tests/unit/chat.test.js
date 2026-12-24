import { expect, it, vi } from 'vitest';
import { chatAttempt } from '../../apps/api/src/modules/chat/rate-limit.js';
import { parseMessage } from '../../apps/api/src/modules/chat/validation.js';

it('trims cricket text, counts Unicode characters and rejects controls and extra fields', () => {
  expect(parseMessage({ text: '  Great shot! 🏏  ' })).toBe('Great shot! 🏏');
  expect(parseMessage({ text: '🏏'.repeat(300) })).toBe('🏏'.repeat(300));
  for (const body of [undefined, {}, { text: ' ' }, { text: 'a\nb' }, { text: 'a\n' }, { text: 'a\u0000b' },
    { text: '🏏'.repeat(301) }, { text: 1 }, { text: 'Hello', userId: 'other' }]) {
    expect(parseMessage(body)).toBeNull();
  }
});

it('uses one shared user key, unique request IDs and rounds retry seconds up', async () => {
  const redis = { eval: vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(1)
    .mockResolvedValueOnce(1001).mockResolvedValueOnce(10000) };
  for (const seconds of [0, 1, 2, 10]) expect(await chatAttempt(redis, 'fan')).toBe(seconds);
  expect(redis.eval.mock.calls.map(([, count, key]) => [count, key])).toEqual(
    Array(4).fill([1, 'chat:rate:fan']),
  );
  expect(new Set(redis.eval.mock.calls.map(([, , , requestId]) => requestId)).size).toBe(4);
});

it('rejects malformed and failed rate-limiter results', async () => {
  for (const result of [null, '0', -1, 10001, NaN]) {
    await expect(chatAttempt({ eval: async () => result }, 'fan')).rejects.toThrow();
  }
  await expect(chatAttempt({ eval: vi.fn().mockRejectedValue(new Error('offline')) }, 'fan')).rejects.toThrow();
});
