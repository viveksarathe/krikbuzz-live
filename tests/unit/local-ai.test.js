import { expect, it, vi } from 'vitest';
import { createGenerator, createHighlightSelector, createModerator, createPlanner } from '../../apps/api/src/services/ai.js';

const local = { AI_MODE: 'local', LOCAL_AI_URL: 'http://llama:8081',
  SARVAM_API_KEY: 'must-not-be-sent', SARVAM_MODEL: 'different-model' };
const reply = content => Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(content) } }] });

it('uses local schema-constrained inference for all four AI flows without sending Sarvam credentials', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(reply({ allow: false }))
    .mockResolvedValueOnce(reply({ tool: 'getMatchState' }))
    .mockResolvedValueOnce(reply({ styles: ['brief', 'score'] }))
    .mockResolvedValueOnce(reply({ ids: ['total', 'wickets', 'overs'] }));
  await expect(createModerator(local, request)('Test message')).resolves.toBe(false);
  await expect(createPlanner(local, request)('Score?', { innings: 1, players: [] })).resolves.toEqual({ tool: 'getMatchState' });
  await expect(createGenerator(local, request)([{ seq: 8, totalRuns: 0 }, { seq: 9, totalRuns: 4 }]))
    .resolves.toEqual([{ seq: 8, templateId: 'brief' }, { seq: 9, templateId: 'score' }]);
  await expect(createHighlightSelector(local, request)([{ id: 'total' }, { id: 'wickets' }, { id: 'overs' }]))
    .resolves.toEqual(['total', 'wickets', 'overs']);
  for (const [url, options] of request.mock.calls) {
    expect(url).toBe('http://llama:8081/v1/chat/completions');
    expect(options).toMatchObject({ redirect: 'error', headers: { 'Content-Type': 'application/json' } });
    expect(Object.keys(options.headers)).toEqual(['Content-Type']);
    const body = JSON.parse(options.body);
    expect(body).toMatchObject({ model: 'qwen3.5-0.8b', response_format: { type: 'json_schema' } });
    expect(options.body).not.toContain(local.SARVAM_API_KEY);
  }
});

it('rejects other origins and fails moderation closed on invalid output', async () => {
  const request = vi.fn().mockResolvedValueOnce(reply({ allow: 'true' }));
  await expect(createModerator({ ...local, LOCAL_AI_URL: 'http://llama:8081@external.example' }, request)('test'))
    .rejects.toThrow('Moderation unavailable');
  expect(request).not.toHaveBeenCalled();
  await expect(createModerator(local, request)('test')).rejects.toThrow('Moderation unavailable');
  expect(request).toHaveBeenCalledTimes(1);
});

it('supplies only matching public player records to the local Ask planner', async () => {
  const request = vi.fn().mockResolvedValueOnce(reply({ tool: 'getMatchState' }));
  await createPlanner(local, request)('How many runs has Holt scored?', { innings: 1, players: [
    { id: 'holt-id', name: 'Varun Holt', teamId: 'team-one' },
    { id: 'ridge-id', name: 'Dhruv Ridge', teamId: 'team-two' },
  ] });
  const { messages } = JSON.parse(request.mock.calls[0][1].body);
  expect(JSON.parse(messages[1].content)).toEqual({
    question: 'How many runs has Holt scored?', innings: 1, players: [{ id: 'holt-id', name: 'Varun Holt' }],
  });
});
