import { test, expect } from '@playwright/test';

const cycleId = '00000000-0000-4000-8000-000000000001';
const match = {
  id: 'demo', status: 'live', cycleId, innings: 1, lastSeq: 3, predictionOver: 2,
  teams: [{ id: 'home', name: 'Harbor XI', shortName: 'HBR' }, { id: 'away', name: 'Summit XI', shortName: 'SMT' }],
  battingTeamId: 'home', strikerId: 'dev', nonStrikerId: 'ari', bowlerId: 'om', winnerTeamId: null,
  score: { runs: 6, wickets: 0, extras: 1, legalBalls: 2, overs: '0.2', runRate: 18, target: null, requiredRate: null },
};

function delivery(seq, runs) {
  return {
    type: 'ball', matchId: 'demo', cycleId, seq, innings: 1, over: 1, overNo: 1, deliveryInOver: seq,
    legalBallInOver: seq - 1, legalBallNo: seq - 1, batterId: 'dev', nonStrikerId: 'ari', bowlerId: 'om',
    batRuns: 2, totalRuns: 2, extraRuns: 0, extraType: 'none', isLegal: true, isWicket: false,
    boundary: null, freeHitPending: false, overCompleted: false, inningsCompleted: false, cycleCompleted: false,
    score: { ...match.score, runs, legalBalls: seq - 1, overs: '0.' + (seq - 1), runRate: 6 * runs / (seq - 1) },
    committedAt: '2026-12-24T00:00:03.000Z', commentary: null,
  };
}

async function watch(page, role = 'fan', failHistory = false, extra = []) {
  const user = { id: 'fan', name: 'Uma', email: 'fan@example.test', role };
  const token = 'fixture-session';
  const posts = [];
  const predictions = [];
  const summaries = [];
  const messages = [];
  const balls = [
    { ...delivery(1, 4), batterId: 'ari', nonStrikerId: 'dev', batRuns: 4, totalRuns: 4, boundary: 4,
      legalBallNo: 1, legalBallInOver: 1, score: { ...match.score, runs: 4, legalBalls: 1, overs: '0.1', runRate: 24, extras: 0 } },
    { ...delivery(2, 5), batterId: 'ari', nonStrikerId: 'dev', batRuns: 0, totalRuns: 1, extraRuns: 1,
      extraType: 'wide', isLegal: false, score: { ...match.score, runs: 5, legalBalls: 1, overs: '0.1', runRate: 30 } },
    { ...delivery(3, 6), batterId: 'ari', nonStrikerId: 'dev', batRuns: 1, totalRuns: 1 },
  ];
  balls.push(...extra);
  const cursors = [];
  const sockets = [];
  await page.routeWebSocket('**/ws?*', socket => {
    sockets.push(socket);
    const since = Number(new URL(socket.url()).searchParams.get('since'));
    cursors.push(since);
    for (const ball of balls) if (ball.seq > since) socket.send(JSON.stringify(ball));
    socket.send(JSON.stringify({ type: 'sync_complete', lastSeq: balls.at(-1)?.seq ?? match.lastSeq }));
  });
  await page.route('**/api/**', route => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    if (failHistory && pathname.endsWith('/balls')) {
      failHistory = false;
      return route.fulfill({ status: 503, json: { error: { message: 'History unavailable' } } });
    }
    if (req.method() === 'POST') {
      const data = req.postDataJSON();
      if (pathname === '/api/auth/login') return route.fulfill({ json: { token, user } });
      if (req.headers().authorization !== 'Bearer ' + token) return route.fulfill({ status: 401, json: {} });
      posts.push({ pathname, data });
      if (pathname.endsWith('/predictions')) {
        const prediction = { ...data, id: 'prediction', cycleId, userId: user.id, status: 'pending', points: null };
        predictions.push(prediction);
        return route.fulfill({ status: 201, json: prediction });
      }
      if (pathname.endsWith('/chat')) {
        const message = { ...data, id: 'message', cycleId, matchId: 'demo', userId: user.id, name: user.name,
          createdAt: '2026-12-24T00:00:03.000Z' };
        messages.unshift(message);
        return route.fulfill({ status: 201, json: message });
      }
      if (pathname.endsWith('/ask')) {
        return route.fulfill({ json: { answer: 'Harbor XI has six runs.', status: 'answered', cycleId, asOfSeq: 3,
          evidence: [{ metric: 'total_runs', value: 6, sourceSeqs: [1, 2, 3] }] } });
      }
      if (pathname.endsWith('/simulate') && role === 'admin') {
        const ball = delivery(4, 8);
        balls.push(ball);
        sockets.at(-1).send(JSON.stringify(ball));
        return route.fulfill({ json: ball });
      }
    }
    const latest = balls.at(-1);
    const since = Number(searchParams.get('since'));
    const until = Number(searchParams.get('until') ?? latest.seq);
    const snapshot = { ...match, lastSeq: latest.seq, predictionOver: latest.over + 1,
      score: { ...match.score, ...latest.score } };
    const fixtures = {
      '/api/matches': { matches: [snapshot] },
      '/api/matches/demo': snapshot,
      '/api/matches/demo/scorecard': { cycleId, innings: [{
        number: 1, battingTeamId: 'home', bowlingTeamId: 'away',
        players: [{ id: 'ari', name: 'Ari Vale', teamId: 'home', batRuns: 5, ballsFaced: 2, fours: 1,
          sixes: 0, isOut: false, wickets: 0, runsConceded: 0, bowlingLegalBalls: 0, dots: 0 },
        { id: 'om', name: 'Om Stone', teamId: 'away', batRuns: 0, ballsFaced: 0, fours: 0,
          sixes: 0, isOut: false, wickets: 0, runsConceded: 6, bowlingLegalBalls: 2, dots: 0 }],
      }] },
      '/api/matches/demo/balls': { balls: balls.filter(ball => ball.seq > since && ball.seq <= until) },
      '/api/matches/demo/leaderboard': { cycleId, leaderboard: [] },
      '/api/matches/demo/predictions/me': { cycleId, predictions },
      '/api/matches/demo/chat': { messages, nextBefore: null },
      '/api/matches/demo/commentary': { commentary: [] },
      '/api/matches/demo/summaries': { summaries },
    };
    return route.fulfill({ json: fixtures[pathname] ?? {}, status: fixtures[pathname] ? 200 : 404 });
  });
  await page.goto('/');
  await expect(page.getByText('Krikbuzz Live', { exact: true })).toBeVisible();
  await expect(page.getByText('6/0', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Live', { exact: true }).first()).toBeVisible();
  function play(runs, wide = false) {
    const previous = balls.at(-1).score;
    const seq = balls.length + 1;
    const over = Math.floor(previous.legalBalls / 6) + 1;
    const legalBalls = previous.legalBalls + Number(!wide);
    const total = previous.runs + runs;
    const ball = {
      ...delivery(seq, total), over, overNo: over,
      deliveryInOver: balls.filter(b => b.over === over).length + 1,
      legalBallNo: legalBalls, legalBallInOver: legalBalls - (over - 1) * 6,
      batRuns: wide ? 0 : runs, totalRuns: runs, extraRuns: wide ? runs : 0,
      extraType: wide ? 'wide' : 'none', isLegal: !wide, overCompleted: !wide && legalBalls % 6 === 0,
      score: { ...previous, runs: total, extras: previous.extras + (wide ? runs : 0), legalBalls,
        overs: Math.floor(legalBalls / 6) + '.' + legalBalls % 6, runRate: 6 * total / legalBalls },
    };
    balls.push(ball);
    sockets.at(-1).send(JSON.stringify(ball));
  }
  return { sockets, cursors, balls, posts, predictions, summaries, play };
}

test('the scorecard shows late innings highlights and their evidence', async ({ page }) => {
  const { sockets, summaries } = await watch(page);
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  await page.route('**/api/matches/demo/summaries', async route => {
    started.resolve();
    await finish.promise;
    await route.fulfill({ json: { summaries: [] } }).catch(() => {});
  }, { times: 1 });
  try {
    await page.getByRole('button', { name: 'Scorecard', exact: true }).click();
    await started.promise;
    summaries.push({ cycleId, cycleNo: 1, innings: 1, finalSeq: 3, source: 'ai', highlights: [
      { id: 'total', text: '6 runs scored.', sourceSeqs: [3] },
      { id: 'wickets', text: '0 wickets lost.', sourceSeqs: [3] },
      { id: 'overs', text: '0.2 overs completed.', sourceSeqs: [3] },
    ] });
    sockets.at(-1).send(JSON.stringify({ type: 'innings_summary', cycleId, innings: 1, finalSeq: 3 }));
    await page.getByText('Match 1 · Innings 1 · AI selected').click();
    const panel = page.getByRole('region', { name: 'Innings highlights' });
    await expect(panel.getByRole('listitem')).toHaveCount(3);
    await expect(panel.getByText('Evidence: balls 3').first()).toBeVisible();
  } finally {
    finish.resolve();
  }
});

test('guests can watch the live match and navigate without signing in', async ({ page }) => {
  const { cursors } = await watch(page);
  await expect.poll(() => cursors.at(-1)).toBe(3);
  for (const name of ['Feed', 'Scorecard', 'Predict', 'Chat', 'Ask']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await expect(page.getByRole('button', { name: 'Sign in', exact: true }).first()).toBeVisible();
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
});

function button(page, name) {
  return page.getByRole('button', { name, exact: true });
}

async function signIn(page) {
  await button(page, 'Sign in').first().click();
  await page.getByLabel('Email', { exact: true }).fill('fan@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-password');
  await button(page, 'Sign in').last().click();
}

test('voice Ask edits and submits a transcript without sending audio to Krikbuzz', async ({ page }) => {
  await page.addInitScript(() => {
    globalThis.SpeechRecognition = class {
      start() { globalThis.rehearsalSpeech = this; }
      abort() { this.stopped = true; }
    };
  });
  const { posts } = await watch(page);
  await signIn(page);
  await button(page, 'Ask').click();
  const question = page.getByLabel('Question', { exact: true });
  await button(page, 'Use microphone').click();
  await expect(page.getByText('Listening…')).toBeVisible();
  expect(await page.evaluate(() => globalThis.rehearsalSpeech.lang)).toBe('en-IN');
  await page.evaluate(() => {
    const result = Object.assign([{ transcript: 'current score' }], { isFinal: true });
    globalThis.rehearsalSpeech.onresult({ results: [result] });
  });
  await expect(question).toHaveValue('current score');
  expect(posts).toEqual([]);
  await question.fill('What is the current score?');
  await button(page, 'Ask the Match').click();
  await expect(page.getByText('Harbor XI has six runs.')).toBeVisible();
  expect(posts).toEqual([{ pathname: '/api/matches/demo/ask', data: { question: 'What is the current score?' } }]);
});

test('voice Ask preserves typed input after cancellation, denial and leaving the panel', async ({ page }) => {
  await page.addInitScript(() => {
    globalThis.SpeechRecognition = class {
      start() { globalThis.rehearsalSpeech = this; }
      abort() { this.stopped = true; }
    };
  });
  await watch(page);
  await signIn(page);
  await button(page, 'Ask').click();
  const question = page.getByLabel('Question', { exact: true });
  await question.fill('Typed question');
  await button(page, 'Use microphone').click();
  await button(page, 'Cancel voice input').click();
  expect(await page.evaluate(() => globalThis.rehearsalSpeech.stopped)).toBe(true);
  await expect(question).toHaveValue('Typed question');
  await button(page, 'Use microphone').click();
  await page.evaluate(() => globalThis.rehearsalSpeech.onerror({ error: 'not-allowed' }));
  await expect(page.getByText(/Microphone access was blocked/)).toBeVisible();
  await expect(question).toHaveValue('Typed question');
  await button(page, 'Use microphone').click();
  await page.evaluate(() => globalThis.rehearsalSpeech.onend());
  await expect(page.getByText(/No speech was captured/)).toBeVisible();
  await expect(question).toHaveValue('Typed question');
  await button(page, 'Use microphone').click();
  await button(page, 'Feed').click();
  await expect.poll(() => page.evaluate(() => globalThis.rehearsalSpeech.stopped)).toBe(true);
});

test('voice Ask keeps the typed flow available without browser recognition', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, 'SpeechRecognition', { value: undefined });
    Object.defineProperty(globalThis, 'webkitSpeechRecognition', { value: undefined });
  });
  const { posts } = await watch(page);
  await signIn(page);
  await button(page, 'Ask').click();
  await expect(page.getByText('Voice input is unavailable in this browser.')).toBeVisible();
  await page.getByLabel('Question', { exact: true }).fill('What is the score?');
  await button(page, 'Ask the Match').click();
  await expect(page.getByText('Harbor XI has six runs.')).toBeVisible();
  expect(posts).toEqual([{ pathname: '/api/matches/demo/ask', data: { question: 'What is the score?' } }]);
});

test('restores the session after refresh and closing the original tab', async ({ page, context }) => {
  await watch(page);
  const token = 'header.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.signature';
  await page.route('**/api/auth/login', route => route.fulfill({
    json: { token, user: { id: 'fan', name: 'Vivek', role: 'fan' } },
  }));
  await button(page, 'Sign in').click();
  await page.getByLabel('Email', { exact: true }).fill('fan@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.locator('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(button(page, 'Sign out')).toBeVisible();
  await page.reload();
  await expect(button(page, 'Sign out')).toBeVisible();
  await page.close();
  const reopened = await context.newPage();
  await watch(reopened);
  await expect(button(reopened, 'Sign out')).toBeVisible();
  await expect(reopened.locator('.account span')).toHaveText('Vivek');
  const second = await context.newPage();
  await watch(second);
  await expect(button(second, 'Sign out')).toBeVisible();
  await button(reopened, 'Sign out').click();
  await expect(button(second, 'Sign in')).toBeVisible();
  await second.close();
  await reopened.reload();
  await expect(button(reopened, 'Sign in')).toBeVisible();
  await expect(reopened.locator('link[rel="icon"]')).toHaveAttribute('href', '/krikbuzz-mark.svg');
});

test('reconnects from the last applied sequence and replays missed balls', async ({ page }) => {
  const { sockets, cursors, balls } = await watch(page);
  const fourth = { ...delivery(4, 8), commentary: {
    matchId: 'demo', cycleId, ballSeq: 4, text: 'Wells plays through cover.', source: 'ai', model: 'fixture',
  } };
  balls.push(fourth);
  sockets.at(-1).send(JSON.stringify(fourth));
  await expect(page.getByText('8/0', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Wells plays through cover.', { exact: true })).toBeVisible();
  balls.push(delivery(5, 10), { ...delivery(6, 12), commentary: {
    matchId: 'demo', cycleId, ballSeq: 6, text: 'Wells plays a forward defence.', source: 'ai', model: 'fixture',
  } });
  await sockets.at(-1).close({ code: 1012, reason: 'Restart' });
  await expect.poll(() => cursors.at(-1)).toBe(4);
  await expect(page.getByText('12/0', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Wells plays a forward defence.', { exact: true })).toBeVisible();
  await expect(page.getByText('Live', { exact: true }).first()).toBeVisible();
});

test('fans can predict, post to chat and ask a question with their authenticated session', async ({ page }) => {
  const { posts, predictions, play } = await watch(page);
  await signIn(page);
  await button(page, 'Predict').click();
  await button(page, '0–5').click();
  await expect(page.getByText('Innings 1 · Over 2')).toBeVisible();
  await expect(button(page, 'Confirm 0–5 runs')).toBeFocused();
  await button(page, 'Change').click();
  await expect(button(page, '0–5')).toBeFocused();
  await button(page, '6–10').click();
  await expect(posts).toHaveLength(0);
  await button(page, 'Confirm 6–10 runs').click();
  await expect.poll(() => posts[0]).toMatchObject({
    pathname: '/api/matches/demo/predictions', data: { cycleId, innings: 1, over: 2, bucket: '6-10' },
  });
  await expect(page.getByText('Waiting for the over to finish')).toBeVisible();
  await expect(button(page, 'Confirm 6–10 runs')).toHaveCount(0);
  Object.assign(predictions[0], { status: 'scored', points: 3, actualRuns: 11, actualBucket: '11+' });
  // Finish the first over, then score 11 across the second.
  for (const runs of [0, 0, 0, 0, 2, 2, 2, 2, 2, 1]) play(runs);
  await expect(page.getByRole('row', { name: /1.*2.*6–10.*11.*3/ })).toBeVisible();
  await expect(page.getByText('3 points', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  await button(page, 'Chat').click();
  await page.getByLabel('Message', { exact: true }).fill('Lovely shot!');
  await button(page, 'Send').click();
  await expect(page.getByText('Lovely shot!', { exact: true })).toBeVisible();
  expect(posts[1]).toEqual({ pathname: '/api/matches/demo/chat', data: { text: 'Lovely shot!' } });
  await button(page, 'Ask').click();
  await page.getByLabel('Question', { exact: true }).fill('How many runs?');
  await button(page, 'Ask the Match').click();
  await expect(page.getByText('Harbor XI has six runs.')).toBeVisible();
  expect(posts[2]).toEqual({ pathname: '/api/matches/demo/ask', data: { question: 'How many runs?' } });
  await expect(button(page, 'Simulate ball')).toHaveCount(0);
});

test('a draft expires on the first delivery and never carries into the next over', async ({ page }) => {
  const { posts, play } = await watch(page);
  await signIn(page);
  await button(page, 'Predict').click();
  await button(page, '11+').click();
  await expect(button(page, 'Confirm 11+ runs')).toBeVisible();
  for (let i = 0; i < 4; i++) play(0);
  await expect(page.getByText('1.0 overs')).toBeVisible();
  await expect(button(page, 'Confirm 11+ runs')).toBeVisible();
  play(1, true);
  await expect(page.getByText('Innings 1 · Over 3')).toBeVisible();
  await expect(button(page, 'Confirm 11+ runs')).toHaveCount(0);
  await expect(button(page, '11+')).toBeEnabled();
  expect(posts).toHaveLength(0);
});

test('shows the opening window when a new cycle starts after the final snapshot', async ({ page }) => {
  const { sockets } = await watch(page);
  await signIn(page);
  await button(page, 'Predict').click();
  await button(page, '6–10').click();
  let nextCycle = false;
  await page.route('**/api/matches/demo', route => route.fulfill({ json: nextCycle
    ? { ...match, cycleId: '00000000-0000-4000-8000-000000000002', lastSeq: 4, predictionOver: 1, score: null }
    : { ...match, status: 'finished', lastSeq: 4, predictionOver: null } }));
  sockets.at(-1).send(JSON.stringify({ ...delivery(4, 7), innings: 2, inningsCompleted: true, cycleCompleted: true }));
  await expect(page.getByText('No open prediction window.')).toBeVisible();
  nextCycle = true;
  await expect(page.getByText('Innings 1 · Over 1')).toBeVisible();
  await expect(button(page, 'Confirm 6–10 runs')).toHaveCount(0);
});

test('an admin can advance the match using the protected simulation route', async ({ page }) => {
  const { posts } = await watch(page, 'admin');
  await signIn(page);
  await button(page, 'Simulate ball').click();
  await expect(page.getByText('8/0', { exact: true }).first()).toBeVisible();
  expect(posts).toEqual([{ pathname: '/api/matches/demo/simulate', data: {} }]);
});

test('keeps the last score visible offline and resumes live playback online', async ({ page, context }) => {
  const { cursors } = await watch(page);
  await context.setOffline(true);
  await expect(page.getByText('Offline', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('6/0', { exact: true }).first()).toBeVisible();
  const attempts = cursors.length;
  await context.setOffline(false);
  await expect.poll(() => cursors.length).toBeGreaterThan(attempts);
  expect(cursors.at(-1)).toBe(3);
  await expect(page.getByText('Live', { exact: true }).first()).toBeVisible();
});

test('shows recoverable errors and exposes keyboard navigation on a scheduled match', async ({ page }) => {
  let available = false;
  await page.route('**/api/matches', route => route.fulfill(available
    ? { json: { matches: [{ ...match, status: 'scheduled', lastSeq: 0, score: null, cycleId: null }] } }
    : { status: 503, json: { error: { message: 'Match service unavailable' } } }));
  await page.route('**/api/matches/demo**', route => {
    const path = new URL(route.request().url()).pathname;
    const data = {
      '/api/matches/demo': { ...match, status: 'scheduled', lastSeq: 0, score: null, cycleId: null },
      '/api/matches/demo/scorecard': { cycleId: null, innings: [] },
      '/api/matches/demo/balls': { balls: [] },
      '/api/matches/demo/commentary': { commentary: [] },
      '/api/matches/demo/leaderboard': { cycleId: null, leaderboard: [] },
      '/api/matches/demo/chat': { messages: [] },
    };
    return route.fulfill({ json: data[path] });
  });
  await page.routeWebSocket('**/ws?*', socket => socket.send(JSON.stringify({ type: 'sync_complete', lastSeq: 0 })));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Match service unavailable');
  available = true;
  await button(page, 'Try again').click();
  await expect(page.getByText('Waiting for the first delivery.')).toBeVisible();
  await button(page, 'Feed').focus();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Scorecard')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Scorecard unavailable until play begins.')).toBeVisible();
});

test('keeps the message editable after moderation rejection and displays an unsupported answer', async ({ page }) => {
  await watch(page);
  await signIn(page);
  await page.route('**/api/matches/demo/chat', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 422, json: { error: { message: 'Message rejected by moderation' } } })
    : route.fallback());
  await button(page, 'Chat').click();
  await page.getByLabel('Message', { exact: true }).fill('Rejected fixture');
  await button(page, 'Send').click();
  await expect(page.getByRole('alert')).toHaveText('Message rejected by moderation');
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('Rejected fixture');
  await page.route('**/api/matches/demo/ask', route => route.fulfill({ json: {
    answer: 'No recorded weather data.', status: 'unsupported', asOfSeq: 3, cycleId, evidence: [],
  } }));
  await button(page, 'Ask').click();
  await page.getByLabel('Question', { exact: true }).fill('Will it rain?');
  await button(page, 'Ask the Match').click();
  await expect(page.getByText('No recorded weather data.')).toBeVisible();
  await expect(page.getByText(/Evidence through ball/)).toHaveCount(0);
});

test('retries failed history without reconnecting the live socket', async ({ page }) => {
  const { sockets } = await watch(page, 'fan', true);
  await expect(page.getByRole('alert')).toContainText('History unavailable');
  const connections = sockets.length;
  await button(page, 'Retry').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Om Stone to Ari Vale').first()).toBeVisible();
  expect(sockets.length).toBe(connections);
});

test('recovers a missed commentary line beyond the newest page on reconnect', async ({ page }) => {
  const extra = Array.from({ length: 52 }, (_, index) => delivery(index + 4, 6));
  const { sockets } = await watch(page, 'fan', false, extra);
  await button(page, 'Older deliveries').click();
  await expect(page.getByText('0.1 · #1')).toBeVisible();
  await page.route('**/api/matches/demo/commentary?*', route => {
    const since = Number(new URL(route.request().url()).searchParams.get('since'));
    return route.fulfill({ json: { commentary: since < 1
      ? [{ matchId: 'demo', cycleId, ballSeq: 1, text: 'Late boundary commentary.' }] : [] } });
  });
  await sockets.at(-1).close({ code: 1012 });
  await expect(page.getByText('Late boundary commentary.')).toBeVisible();
});

test('Ask shows a total and breakdown and hides the previous result when editing', async ({ page }) => {
  await watch(page);
  await signIn(page);
  await page.route('**/api/matches/demo/ask', route => route.fulfill({ json: {
    answer: '25 runs in overs 2–4 of innings 1.', status: 'answered', asOfSeq: 24, cycleId,
    breakdown: [9, 8, 8].map((n, i) => ({ label: 'Over ' + (i + 2), value: n + ' runs' })),
    evidence: [{ metric: 'total_runs', value: 9, sourceSeqs: [7, 8, 9, 10, 11, 12] }],
  } }));
  await button(page, 'Ask').click();
  const question = page.getByLabel('Question', { exact: true });
  await question.fill('last 3 over total run');
  await button(page, 'Ask the Match').click();
  await expect(page.getByText('25 runs in overs 2–4 of innings 1.')).toBeVisible();
  await expect(page.locator('.answer-breakdown dt')).toHaveText(['Over 2', 'Over 3', 'Over 4']);
  await question.fill('Who took the most wickets?');
  await expect(page.locator('.answer')).toHaveCount(0);
});

test('tracker counts extras without consuming legal slots and filters preserve the live total', async ({ page }) => {
  const { play, balls, sockets } = await watch(page);
  const tracker = page.getByRole('region', { name: 'Ball tracker' });
  await expect(tracker).toContainText('6 runs · 0 wkts');
  await expect(tracker.locator('.pending-ball')).toHaveCount(4);
  await expect(tracker.locator('.over-strip span')).toHaveText(['4', 'Wd', '1', '·', '·', '·', '·']);
  await button(page, 'Fours').click();
  await expect(page.locator('.feed li')).toHaveCount(1);
  await button(page, 'Wickets').click();
  await expect(page.locator('.feed li')).toHaveCount(0);
  const wicket = { ...delivery(4, 6), isWicket: true, batRuns: 0, totalRuns: 0,
    score: { ...delivery(4, 6).score, wickets: 1 } };
  balls.push(wicket);
  sockets.at(-1).send(JSON.stringify(wicket));
  await expect(tracker).toContainText('6 runs · 1 wkt');
  await expect(tracker.locator('.pending-ball')).toHaveCount(3);
  await expect(page.locator('.feed li')).toHaveCount(1);
  await button(page, 'Highlights').click();
  await expect(page.locator('.feed li')).toHaveCount(2);
  await button(page, 'Sixes').click();
  await expect(page.locator('.feed li')).toHaveCount(0);
  await button(page, 'Overs').click();
  for (let i = 0; i < 3; i++) play(1);
  await expect(tracker).toContainText('Over 2');
  await expect(tracker.locator('.pending-ball')).toHaveCount(6);
  await expect(page.locator('.over-block')).toContainText('9 runs in over');
  await expect(page.locator('.feed li')).toHaveCount(0);
  await button(page, 'Innings').click();
  await expect(page.locator('.over-block')).toHaveCount(0);
  await button(page, 'All').click();
  await expect(page.locator('.feed li')).toHaveCount(7);
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth)).toBe(true);
});

test('install uses a browser prompt when available and offers a manual guide otherwise', async ({ page }) => {
  await watch(page);
  await button(page, 'Install app').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await button(page, 'Close').click();
  await page.addInitScript(() => {
    const observer = new globalThis.MutationObserver(() => {
      if (!globalThis.document.querySelector('link[rel=manifest]')) return;
      observer.disconnect();
      const event = new Event('beforeinstallprompt', { cancelable: true });
      event.prompt = async () => {
        globalThis.promptCalled = true;
        return { outcome: 'dismissed' };
      };
      globalThis.dispatchEvent(event);
    });
    observer.observe(globalThis.document, { childList: true, subtree: true });
  });
  await page.reload();
  await button(page, 'Install app').click();
  await expect.poll(() => page.evaluate(() => globalThis.promptCalled)).toBe(true);
  await expect(button(page, 'Install app')).toBeVisible();
  await page.evaluate(() => globalThis.dispatchEvent(new Event('appinstalled')));
  await expect(button(page, 'Install app')).toHaveCount(0);
});

test('refresh resumes from the committed cursor and counts only ordered replay', async ({ page }) => {
  const { balls, cursors, sockets } = await watch(page);
  const key = 'krikbuzz:cursor:v1:demo';
  await expect.poll(() => page.evaluate(k => globalThis.localStorage.getItem(k), key)).toBe('3');
  const next = { ...delivery(4, 8), cycleId: '00000000-0000-4000-8000-000000000002' };
  balls.push(next, { ...next, seq: 5, deliveryInOver: 2 });
  await page.routeWebSocket('**/ws?*', socket => {
    cursors.push(Number(new URL(socket.url()).searchParams.get('since')));
    sockets.push(socket);
    socket.send(JSON.stringify(next));
    socket.send(JSON.stringify(next));
  });
  await page.reload();
  await expect.poll(() => cursors.at(-1)).toBe(3);
  await expect(page.getByText('Catching up', { exact: true })).toBeVisible();
  await expect(page.getByText('Recovered 1 delivery', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(k => globalThis.localStorage.getItem(k), key)).toBe('4');
  sockets.at(-1).send(JSON.stringify(balls.at(-1)));
  sockets.at(-1).send(JSON.stringify({ type: 'sync_complete', lastSeq: 5 }));
  await expect(page.getByText('Live', { exact: true })).toBeVisible();
  await expect(page.getByText('Recovered 2 deliveries', { exact: true })).toBeVisible();
  await expect(page.locator('.feed li .seq')).toHaveText(['#5', '#4', '#3', '#2', '#1']);
  await expect.poll(() => page.evaluate(k => globalThis.localStorage.getItem(k), key)).toBe('5');
  const live = { ...next, seq: 6, deliveryInOver: 3 };
  balls.push(live);
  sockets.at(-1).send(JSON.stringify(live));
  await expect(page.locator('.feed li .seq').first()).toHaveText('#6');
  await button(page, 'Match catch-up').click();
  const dialog = page.getByRole('dialog', { name: 'Match catch-up' });
  await expect(dialog.locator('li strong:first-child')).toHaveText([/#4 /, /#5 /]);
  await button(page, 'Close').click();
});

test('reopening a browser profile in standalone mode restores the previous match cursor', async ({ browser }) => {
  const first = await browser.newContext();
  const original = await first.newPage();
  await watch(original);
  const storageState = await first.storageState();
  await first.close();
  const reopened = await browser.newContext({ storageState });
  try {
    const page = await reopened.newPage();
    await page.addInitScript(() => Object.defineProperty(globalThis.navigator, 'standalone', { value: true }));
    const { cursors } = await watch(page, 'fan', false, [delivery(4, 6), delivery(5, 6)]);
    expect(cursors[0]).toBe(3);
    await expect(page.getByText('Recovered 2 deliveries', { exact: true })).toBeVisible();
    await expect(page.locator('.feed li .seq')).toHaveText(['#5', '#4', '#3', '#2', '#1']);
    await page.reload();
    await expect(page.getByText('Live', { exact: true })).toBeVisible();
    await button(page, 'Match catch-up').click();
    await expect(page.getByRole('dialog').locator('li')).toHaveCount(2);
  } finally {
    await reopened.close();
  }
});

test('invalid and future cursors reset safely without affecting other matches', async ({ page }) => {
  const { cursors } = await watch(page);
  for (const bad of ['-1', 'NaN', '3.5', '9999999999999999999', '99']) {
    await page.evaluate(value => {
      globalThis.localStorage.setItem('krikbuzz:cursor:v1:demo', value);
      globalThis.localStorage.setItem('krikbuzz:cursor:v1:other', '7');
    }, bad);
    await page.reload();
    await expect(page.getByText('Live', { exact: true })).toBeVisible();
    expect(cursors.at(-1)).toBe(3);
    expect(await page.evaluate(() => globalThis.localStorage.getItem('krikbuzz:cursor:v1:other'))).toBe('7');
  }
});

test('a replay gap reconnects at the last processed ball without counting duplicates', async ({ page }) => {
  const { sockets, balls, cursors } = await watch(page);
  balls.push(delivery(4, 8), delivery(5, 10), delivery(6, 12));
  const socket = sockets.at(-1);
  socket.send(JSON.stringify(balls[3]));
  socket.send(JSON.stringify(balls[5]));
  await expect.poll(() => cursors.at(-1)).toBe(4);
  await expect(page.getByText('Recovered 2 deliveries', { exact: true })).toBeVisible();
  await expect(page.locator('.feed li .seq')).toHaveText(['#6', '#5', '#4', '#3', '#2', '#1']);
});

test('match catch-up pages the missed range beyond the visible feed', async ({ page }) => {
  await page.addInitScript(() => {
    globalThis.localStorage.setItem('krikbuzz:cursor:v1:demo', '3');
  });
  const backlog = Array.from({ length: 251 }, (_, i) => ({
    ...delivery(i + 4, 6), deliveryInOver: i % 6 + 1,
    over: Math.floor(i / 6) % 20 + 1, cycleId: 'cycle-' + Math.floor(i / 120),
  }));
  await watch(page, 'fan', false, backlog);
  await expect(page.getByText('Recovered 251 deliveries')).toBeVisible();
  await button(page, 'Match catch-up').click();
  const rows = page.getByRole('dialog').locator('li');
  await expect(rows).toHaveCount(50);
  await expect(rows.first()).toContainText('#4 ');
  await expect(rows.last()).toContainText('#53 ');
  await button(page, 'Next').click();
  await expect(rows.first()).toContainText('#54 ');
  await button(page, 'Previous').click();
  await expect(rows.first()).toContainText('#4 ');
});

test('a returning tab replays from its own cursor even when another tab advanced the shared one', async ({ page }) => {
  const { balls, cursors } = await watch(page);
  balls.push(delivery(4, 6), delivery(5, 6));
  await page.evaluate(() => globalThis.localStorage.setItem('krikbuzz:cursor:v1:demo', '5'));
  await page.reload();
  await expect(page.getByText('Recovered 2 deliveries')).toBeVisible();
  expect(cursors.at(-1)).toBe(3);
});

test('returning to a hidden tab catches up before the next live delivery', async ({ page }) => {
  const { balls, cursors } = await watch(page);
  await page.evaluate(() => {
    Object.defineProperty(globalThis.document, 'hidden', { configurable: true, value: true });
    globalThis.document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByText('Reconnecting', { exact: true })).toBeVisible();
  balls.push(delivery(4, 8), delivery(5, 10));
  await page.evaluate(() => {
    Object.defineProperty(globalThis.document, 'hidden', { configurable: true, value: false });
    globalThis.document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByText('Recovered 2 deliveries')).toBeVisible();
  expect(cursors).toEqual([3, 3]);
  await expect(page.getByText('Live', { exact: true })).toBeVisible();
});

test('Match catch-up is visible on a fresh visit and shows recent deliveries in order', async ({ page }) => {
  await watch(page);
  await button(page, 'Match catch-up').click();
  const dialog = page.getByRole('dialog', { name: 'Match catch-up' });
  await expect(dialog).toContainText('Latest 3 deliveries');
  await expect(dialog.locator('li strong:first-child')).toHaveText([/#1 /, /#2 /, /#3 /]);
  await button(page, 'Close').click();
  await expect(button(page, 'Match catch-up')).toBeVisible();
});
