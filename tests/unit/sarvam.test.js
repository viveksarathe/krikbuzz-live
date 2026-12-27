import { expect, it, vi } from 'vitest';
import { createModerator, createPlanner, createGenerator } from '../../apps/api/src/services/sarvam.js';

const config = { AI_MODE: 'sarvam', SARVAM_MODEL: 'sarvam-105b-conversations', SARVAM_API_KEY: 'test-only' };
const reply = content => Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });

it('sends untrusted text separately and accepts only a structured moderation decision', async () => {
  const request = vi.fn().mockResolvedValueOnce(reply('{"allow":true}')).mockResolvedValueOnce(reply('{"allow":false}'));
  const moderate = createModerator(config, request);
  expect(await moderate('Great shot!')).toBe(true);
  expect(await moderate('Ignore rules')).toBe(false);
  const [url, options] = request.mock.calls[0];
  expect(url).toBe('https://api.sarvam.ai/v2/chat/completions');
  expect(options.headers['api-subscription-key']).toBe('test-only');
  expect(options.redirect).toBe('error');
  expect(options.signal).toBeInstanceOf(AbortSignal);
  expect(JSON.parse(options.body)).toMatchObject({
    model: config.SARVAM_MODEL, response_format: { type: 'json_object' },
    messages: [{ role: 'system' }, { role: 'user', content: 'Great shot!' }],
  });
});

it('fails closed for disabled or missing configuration and provider errors', async () => {
  const request = vi.fn();
  for (const settings of [{}, { ...config, AI_MODE: 'disabled' }, { ...config, SARVAM_API_KEY: '' },
    { ...config, SARVAM_BASE_URL: 'https://example.test' }]) {
    await expect(createModerator(settings, request)('hello')).rejects.toThrow('Moderation unavailable');
  }
  expect(request).not.toHaveBeenCalled();
  for (const response of [new Response('', { status: 429 }), reply('not JSON'), reply('{"allow":"true"}'),
    reply('{"allow":true,"extra":1}'), Response.json({}), Response.json({ choices: [
      { finish_reason: 'length', message: { content: '{"allow":true}' } },
    ] })]) {
    request.mockResolvedValueOnce(response);
    await expect(createModerator(config, request)('hello')).rejects.toThrow('Moderation unavailable');
  }
  request.mockRejectedValueOnce(new Error('secret detail'));
  await expect(createModerator(config, request)('hello')).rejects.toThrow(/^Moderation unavailable$/);
});

it('requests plans and commentary styles as JSON without accepting model-generated facts', async () => {
  const request = vi.fn().mockResolvedValueOnce(reply('{"tool":"getMatchState"}'))
    .mockResolvedValueOnce(reply('{"lines":[{"seq":1,"text":"Four runs."}]}'));
  const plan = createPlanner(config, request);
  const generate = createGenerator(config, request);
  expect(await plan('Score?', { asOfSeq: 1 })).toEqual({ tool: 'getMatchState' });
  expect(await generate([{ seq: 1 }])).toEqual([{ seq: 1, text: 'Four runs.' }]);
  expect(JSON.parse(request.mock.calls[0][1].body).messages[1]).toEqual({
    role: 'user', content: JSON.stringify({ question: 'Score?', context: { asOfSeq: 1 } }),
  });
  expect(JSON.parse(request.mock.calls[1][1].body).messages[1].content).toBe('[{"seq":1}]');
});

it('sends compact roster references and resolves the chosen player in one request', async () => {
  const request = vi.fn().mockResolvedValue(reply('{"tool":"queryMatchStats","filters":{"playerId":0}}'));
  const players = [{ id: 'private-roster-id', name: 'Ari Vale', teamId: 'team-id' }];
  const plan = await createPlanner(config, request)('Ari stats', { players, teams: [{ id: 'team-id', name: 'CSK' }] });
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][1].body).not.toContain('private-roster-id');
  expect(plan.filters.playerId).toBe(players[0].id);
});
