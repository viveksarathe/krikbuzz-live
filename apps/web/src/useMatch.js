import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { request } from './api.js';

const pageSize = 50;
const maxFeed = 250;

export function acceptBall(state, ball) {
  if (ball.matchId !== state.id || !Number.isSafeInteger(ball.seq)) return null;
  if (ball.seq <= state.cursor) return state;
  if (ball.seq !== state.cursor + 1) return null;
  const commentary = { ...state.commentary };
  delete commentary[ball.seq - maxFeed];
  if (ball.commentary) commentary[ball.seq] = ball.commentary;
  return { ...state, cursor: ball.seq, latest: ball, commentary, balls: [ball, ...state.balls].slice(0, maxFeed) };
}

export function mergeHistory(state, history) {
  const bySeq = new Map(state.balls.map(ball => [ball.seq, ball]));
  for (const ball of history) {
    if (ball.matchId === state.id && ball.seq <= state.cursor && !bySeq.has(ball.seq)) bySeq.set(ball.seq, ball);
  }
  const balls = [...bySeq.values()].sort((a, b) => b.seq - a.seq).slice(0, maxFeed);
  return { ...state, balls };
}

export function mergeSnapshot(snapshot, event) {
  if (!event || snapshot.lastSeq >= event.seq) return snapshot;
  const { cycleId, innings, score, seq, winnerTeamId, cycleCompleted } = event;
  const sameInnings = snapshot.cycleId === cycleId && snapshot.innings === innings;
  const remaining = 120 - score.legalBalls;
  return {
    ...snapshot, cycleId, innings, lastSeq: seq, winnerTeamId, status: cycleCompleted ? 'finished' : 'live',
    battingTeamId: snapshot.teams[innings - 1]?.id,
    strikerId: null, nonStrikerId: null, bowlerId: null,
    predictionOver: event.inningsCompleted || event.over === 20 ? null : event.over + 1,
    score: { ...score, requiredRate: score.target && remaining > 0 && !event.inningsCompleted
      ? 6 * (score.target - score.runs) / remaining : null },
    ...(sameInnings && { battingTeamId: snapshot.battingTeamId }),
  };
}

function useResource(id, endpoint, enabled, token, owner) {
  return useQuery({
    queryKey: ['match', id, endpoint, owner],
    queryFn: ({ signal }) => request('/api/matches/' + encodeURIComponent(id) + endpoint, { signal, token }),
    enabled, retry: 1, staleTime: 1000, refetchOnWindowFocus: false,
    ...(endpoint === '' && {
      structuralSharing: (before, after) => before?.lastSeq > after.lastSeq ? before : after,
      // The next cycle can open without a ball or a new sequence number.
      refetchInterval: query => query.state.data?.status === 'finished' ? 1000 : false,
    }),
  });
}

function socketUrl(id, cursor) {
  const url = new URL('/ws', window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = new URLSearchParams({ matchId: id, since: String(cursor) });
  return url.href;
}

function emptyFeed(id) {
  return { id, cursor: 0, balls: [], commentary: {}, connection: 'Connecting', error: null };
}

async function getPage(id, until, signal, sync = false) {
  const since = Math.max(0, until - pageSize);
  const base = '/api/matches/' + encodeURIComponent(id);
  const [history, notes] = await Promise.all([
    request(base + '/balls?since=' + since + '&until=' + until, { signal }),
    request(base + '/commentary?since=' + (sync ? Math.max(0, until - maxFeed) : since), { signal }),
  ]);
  return { balls: history.balls, commentary: notes.commentary.filter(note => note.ballSeq <= until) };
}

function mergeNotes(state, notes) {
  const commentary = { ...state.commentary };
  for (const note of notes) {
    if (note.matchId === state.id && note.ballSeq >= state.cursor - maxFeed + 1 && note.ballSeq <= state.cursor + pageSize) {
      commentary[note.ballSeq] = note;
    }
  }
  return { ...state, commentary };
}

function useStream(id, enabled, cache, refresh) {
  const [feed, setFeed] = useState(() => emptyFeed(id));
  const active = useRef(null);
  const load = useCallback(async (until, sync = false) => {
    const signal = active.current?.signal;
    if (!signal || signal.aborted) return;
    try {
      const { balls, commentary } = await getPage(id, until, signal, sync);
      if (!signal.aborted) setFeed(state => mergeNotes({
        ...mergeHistory(state, balls), error: null, failedPage: null,
      }, commentary));
    } catch (error) {
      if (!signal.aborted) setFeed(state => ({ ...state, error, failedPage: { until, sync } }));
    }
  }, [id]);
  useEffect(() => {
    if (!enabled) return;
    const snapshot = cache.getQueryData(['match', id, '', undefined]);
    const controller = new AbortController();
    active.current = controller;
    let socket;
    let timer;
    let attempts = 0;
    let cursor = snapshot.lastSeq;
    let cycleId = snapshot.cycleId;
    const update = fn => setFeed(state => state.id === id ? fn(state) : state);
    const connection = value => update(state => ({ ...state, connection: value }));
    setFeed({ ...emptyFeed(id), cursor });

    function retry() {
      if (controller.signal.aborted) return;
      connection(navigator.onLine ? 'Reconnecting' : 'Offline');
      const delay = Math.min(10000, 250 * 2 ** attempts++) * (0.8 + Math.random() * 0.2);
      timer = setTimeout(connect, delay);
    }

    function connect() {
      clearTimeout(timer);
      if (!navigator.onLine) {
        connection('Offline');
        return;
      }
      socket = new WebSocket(socketUrl(id, cursor));
      socket.onmessage = ({ data }) => {
        if (controller.signal.aborted) return;
        let event;
        try { event = JSON.parse(data); } catch { socket.close(); return; }
        if (event.type === 'ball') {
          if (event.matchId !== id || !Number.isSafeInteger(event.seq) || event.seq > cursor + 1) {
            socket.close();
            return;
          }
          if (event.seq <= cursor) return;
          cursor = event.seq;
          update(state => acceptBall(state, event));
          if (event.cycleId !== cycleId || event.inningsCompleted || event.overCompleted) {
            cycleId = event.cycleId;
            refresh();
          } else {
            refresh('');
            refresh('/scorecard');
          }
        } else if (event.type === 'sync_complete') {
          if (event.lastSeq !== cursor) return socket.close();
          attempts = 0;
          connection('Live');
          refresh();
          load(cursor, true);
        } else if (event.type === 'commentary') {
          update(state => mergeNotes(state, [event]));
        } else if (event.type === 'chat' || event.type === 'leaderboard') {
          refresh('/' + event.type);
        } else if (event.type === 'innings_summary') {
          // A read started before the summary committed may still be in flight.
          cache.cancelQueries({ queryKey: ['match', id, '/summaries'] })
            .then(() => { if (!controller.signal.aborted) refresh('/summaries'); });
        }
      };
      socket.onclose = retry;
    }
    function offline() {
      clearTimeout(timer);
      connection('Offline');
      socket?.close();
    }
    function online() {
      if (!socket || socket.readyState === WebSocket.CLOSED) connect();
    }
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    connect();
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      socket?.close();
    };
  }, [id, enabled, cache, refresh, load]);

  const loadOlder = async () => {
    const until = feed.balls.at(-1)?.seq - 1;
    if (!until || feed.balls.length >= maxFeed) return;
    await load(until);
  };
  const retryPage = () => {
    if (feed.failedPage) return load(feed.failedPage.until, feed.failedPage.sync);
  };
  return { feed: feed.id === id ? feed : emptyFeed(id), loadOlder, retryPage };
}

export function useMatch(id, session, view) {
  const cache = useQueryClient();
  const snapshot = useResource(id, '', Boolean(id));
  const enabled = Boolean(snapshot.data);
  const invalidate = useCallback(endpoint => cache.invalidateQueries({
    queryKey: endpoint === undefined ? ['match', id] : ['match', id, endpoint],
  }), [cache, id]);
  const refresh = useCallback(() => invalidate(), [invalidate]);
  const { feed, loadOlder, retryPage } = useStream(id, enabled, cache, invalidate);
  const match = enabled ? mergeSnapshot(snapshot.data, feed.latest) : null;
  const card = useResource(id, '/scorecard', enabled);
  const summaries = useResource(id, '/summaries', enabled && view === 'Scorecard');
  const leaderboard = useResource(id, '/leaderboard', enabled);
  const predictions = useResource(id, '/predictions/me', enabled && session?.user.role === 'fan',
    session?.token, session?.user.id);
  const chat = useResource(id, '/chat', enabled);
  const current = query => query.data?.cycleId === match?.cycleId ? query.data : null;
  return {
    match, balls: feed.balls, commentary: feed.commentary, connection: feed.connection,
    card: current(card), leaderboard: current(leaderboard)?.leaderboard ?? [],
    summaries: summaries.data?.summaries ?? [], summariesError: summaries.error,
    summariesLoading: summaries.isLoading,
    predictions: session?.user.role === 'fan' ? current(predictions)?.predictions ?? [] : [],
    messages: chat.data?.messages ?? [], refresh, loadOlder,
    retry: () => Promise.all([refresh(), retryPage()]),
    hasOlder: feed.balls.length < maxFeed && (feed.balls.at(-1)?.seq ?? 0) > 1,
    error: snapshot.error ?? feed.error ?? card.error ?? leaderboard.error ?? predictions.error ?? chat.error,
  };
}
