import { useState } from 'react';
import { request } from './api.js';

export function Scoreboard({ match, connection, session, refresh }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const team = id => match.teams.find(t => t.id === id)?.name;
  const { score } = match;
  async function simulate() {
    setBusy(true);
    setError('');
    try {
      await request('/api/matches/' + encodeURIComponent(match.id) + '/simulate', { token: session.token, body: {} });
      refresh();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="scoreboard" aria-label="Match score">
    <div className="topline">
      <h2>{match.teams.map(t => t.name).join(' vs ')}</h2>
      <span className="status" role="status" data-live={connection === 'Live'}>{connection}</span>
    </div>
    {score ? <>
      <div className="scoreline">
        <div><span>{team(match.battingTeamId)} · Innings {match.innings}</span>
          <div className="score"><strong>{score.runs}/{score.wickets}</strong> <span>{score.overs} overs</span></div>
        </div>
        <dl>
          <div><dt>Run rate</dt><dd>{score.runRate.toFixed(2)}</dd></div>
          {score.target && <div><dt>Target</dt><dd>{score.target}</dd></div>}
          {score.requiredRate != null && <div><dt>Required</dt><dd>{score.requiredRate.toFixed(2)}</dd></div>}
        </dl>
      </div>
      {match.status === 'finished' && <p>{match.winnerTeamId ? team(match.winnerTeamId) + ' won' : 'Match tied'}</p>}
    </> : <p>Waiting for the first delivery.</p>}
    {session?.user.role === 'admin' && <button disabled={busy} onClick={simulate}>Simulate ball</button>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

function outcome(ball) {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return 'Wd';
  if (ball.extraType === 'no_ball') return 'Nb';
  return ball.totalRuns;
}

export function Feed({ data: { balls, commentary, card, loadOlder, hasOlder } }) {
  const names = new Map(card?.innings.flatMap(i => i.players.map(p => [p.id, p.name])));
  return <>
    <h2>Ball by ball</h2>
    {!balls.length && <p>No deliveries yet.</p>}
    <ol className="feed">{balls.map(ball => <li key={ball.seq}>
      <span className="ball" data-highlight={Boolean(ball.boundary || ball.isWicket)}>{outcome(ball)}</span>
      <div>
        <div className="delivery"><strong>{names.get(ball.bowlerId) ?? 'Bowler'} to {names.get(ball.batterId) ?? 'batter'}</strong>
          <span>{ball.score.overs} · #{ball.seq}</span></div>
        <p>{commentary[ball.seq]?.text ?? (ball.isWicket ? 'Wicket' : ball.totalRuns + (ball.totalRuns === 1 ? ' run' : ' runs'))}</p>
        {!commentary[ball.seq] && <small>Commentary pending</small>}
        {commentary[ball.seq]?.source === 'ai' && <small>AI commentary</small>}
        {commentary[ball.seq]?.source === 'fallback' && <small>Score update</small>}
      </div>
    </li>)}</ol>
    {hasOlder && <button onClick={loadOlder}>Older deliveries</button>}
  </>;
}

export function Scorecard({ data: { card, match } }) {
  if (!card?.innings.length) return <p>Scorecard unavailable until play begins.</p>;
  return card.innings.map(innings => {
    const team = id => match.teams.find(t => t.id === id)?.name;
    const batting = innings.players.filter(p => p.teamId === innings.battingTeamId);
    const bowling = innings.players.filter(p => p.teamId === innings.bowlingTeamId && (p.bowlingLegalBalls || p.runsConceded));
    return <section key={innings.number} className="innings">
      <h2>{team(innings.battingTeamId)} · Innings {innings.number}</h2>
      <table><thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
        <tbody>{batting.map(p => <tr key={p.id}>
          <th scope="row">{p.name}{p.isOut ? ' (out)' : p.id === match.strikerId ? ' *' : ''}</th>
          <td>{p.batRuns}</td><td>{p.ballsFaced}</td><td>{p.fours}</td><td>{p.sixes}</td>
          <td>{p.ballsFaced ? (100 * p.batRuns / p.ballsFaced).toFixed(1) : '–'}</td>
        </tr>)}</tbody></table>
      {bowling.length > 0 && <table><thead><tr><th>Bowler</th><th>O</th><th>R</th><th>W</th><th>Econ</th></tr></thead>
        <tbody>{bowling.map(p => <tr key={p.id}><th scope="row">{p.name}</th>
          <td>{Math.floor(p.bowlingLegalBalls / 6)}.{p.bowlingLegalBalls % 6}</td>
          <td>{p.runsConceded}</td><td>{p.wickets}</td>
          <td>{p.bowlingLegalBalls ? (6 * p.runsConceded / p.bowlingLegalBalls).toFixed(2) : '–'}</td>
        </tr>)}</tbody></table>}
    </section>;
  });
}
export function Highlights({ data }) {
  if (data.summariesLoading) return <p role="status">Loading innings highlights…</p>;
  if (data.summariesError) return <p role="status">Innings highlights are currently unavailable.</p>;
  if (!data.summaries.length) return null;
  return <section className="results" aria-label="Innings highlights">
    <h2>Innings highlights</h2>
    {data.summaries.map(summary => <details className="answer" key={summary.cycleId + ':' + summary.innings}>
      <summary>Match {summary.cycleNo} · Innings {summary.innings} · {summary.source === 'ai' ? 'AI selected' : 'Fallback facts'}</summary>
      <ol>{summary.highlights.map(item => <li key={item.id}>
        <p>{item.text}</p><small>Evidence: balls {item.sourceSeqs.join(', ')}</small>
      </li>)}</ol>
    </details>)}
  </section>;
}
