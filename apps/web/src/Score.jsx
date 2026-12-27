import { useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import { request } from './api.js';

const teamCrests = { CSK: '/teams/csk.svg', RCB: '/teams/rcb.svg' };

function TeamBadge({ team }) {
  const crest = teamCrests[team?.shortName];
  if (crest) return <span className="team-crest" data-team={team.shortName}>
    <img src={crest} alt="" width="64" height="64" />
  </span>;
  return team?.shortName ? <span className="team-badge" aria-hidden="true">{team.shortName}</span> : null;
}

export function Scoreboard({ match, connection, recovered, recovery, commentary, session, refresh, balls = [] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const team = id => match.teams.find(t => t.id === id)?.name;
  const { score } = match;
  const matchup = match.teams.map(item => item.name).join(' vs ');
  const shortMatchup = match.teams.every(item => teamCrests[item.shortName]);
  const firstInnings = balls.find(ball => ball.cycleId === match.cycleId && ball.innings === 1 && ball.inningsCompleted)?.score;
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
      <span className="status" role="status" data-live={connection === 'Live'}>{connection}</span>
      {recovered > 0 && <span className="match-format">
        Recovered {recovered} {recovered === 1 ? 'delivery' : 'deliveries'}
      </span>}
      {match.id === 'demo' && <span className="match-format">Demo match</span>}
      <MatchCatchUp match={match} recovery={recovery} balls={balls} commentary={commentary} />
    </div>
    <h2 className="match-title" aria-label={matchup}>
      {shortMatchup ? <>{match.teams[0].shortName}<span className="versus">vs</span>{match.teams[1].shortName}</> : matchup}
    </h2>
    {score ? <>
      <div className="scoreline">
        <div className="matchup-cards">
          {match.teams.map(item => {
            const batting = item.id === match.battingTeamId;
            const total = batting ? score : match.innings === 2 ? firstInnings : null;
            return <div key={item.id} className="batting-card" data-batting={batting}>
              <TeamBadge team={item} />
              <span className="team-card-name">{item.name}</span>
              <div className="team-card-copy">
                {total ? <div className="score"><strong>{total.runs}/{total.wickets}</strong> <span>{total.overs} overs</span></div>
                  : <span className="team-card-status">{match.innings === 1 ? 'Yet to bat' : 'Batted first'}</span>}
              </div>
            </div>;
          })}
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

function MatchCatchUp({ match, recovery, balls, commentary }) {
  const [range, setRange] = useState(null);
  const id = match.id;
  const dialog = useRef(null);
  const [page, setPage] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const size = 50;
  const count = range ? range.through - range.since : 0;

  async function showPage(since, selected = range) {
    const until = Math.min(since + size, selected.through);
    setPending(true);
    setError('');
    try {
      let deliveries = balls.filter(ball => ball.seq > since && ball.seq <= until).reverse();
      if (deliveries.length !== until - since) {
        const path = '/api/matches/' + encodeURIComponent(id) + '/balls?since=' + since + '&until=' + until;
        deliveries = (await request(path)).balls;
      }
      if (deliveries.length !== until - since ||
          deliveries.some((ball, index) => ball.matchId !== id || ball.seq !== since + index + 1)) {
        throw new Error('Incomplete history');
      }
      if (selected.recent) {
        deliveries = deliveries.filter(ball => ball.cycleId === match.cycleId);
        if (!deliveries.length) return;
        since = deliveries[0].seq - 1;
        setRange({ ...selected, since });
      }
      setPage({ since, until, deliveries });
    } catch {
      setError('Could not load these deliveries. Please try again.');
    } finally {
      setPending(false);
    }
  }

  function open() {
    setPage(null);
    setError('');
    setRange(recovery);
    dialog.current.showModal();
    if (recovery) {
      showPage(recovery.since, recovery);
    } else if (match.score && match.lastSeq) {
      const since = Math.max(0, match.lastSeq - 12);
      showPage(since, { since, through: match.lastSeq, recent: true });
    }
  }

  return <>
    <button className="catch-up-button icon-control" onClick={open}>
      <Icon name="history" />Match catch-up
    </button>
    <dialog ref={dialog} className="catch-up" aria-labelledby="catch-up-title">
      <header>
        <h2 id="catch-up-title">Match catch-up</h2>
        <button onClick={() => dialog.current.close()}>Close</button>
      </header>
      {range ? <p>{range.recent ? 'Latest ' + count : count + ' missed'} {count === 1 ? 'delivery' : 'deliveries'}
        {' · '}#{range.since + 1}–#{range.through}</p>
        : !pending && !error && <p>No deliveries yet.</p>}
      {error && <p role="alert">{error}</p>}
      {pending && <p role="status">Loading deliveries…</p>}
      {page && <ol aria-label={range.recent ? 'Recent deliveries, oldest first' : 'Missed deliveries, oldest first'}>
        {page.deliveries.map(ball => <li key={ball.seq}>
          <span className="ball" data-kind={ballKind(ball)}>{outcome(ball)}</span>
          <div>
            <strong>#{ball.seq} · Innings {ball.innings} · {ball.score.overs}</strong>
            <p>{commentary[ball.seq]?.text ?? ball.commentary?.text ??
              (ball.isWicket ? 'Wicket' : ball.totalRuns + (ball.totalRuns === 1 ? ' run' : ' runs'))}</p>
          </div>
          <strong>{ball.score.runs}/{ball.score.wickets}</strong>
        </li>)}
      </ol>}
      {page && count > size && <div className="actions">
        <button disabled={pending || page.since === range.since} onClick={() => showPage(page.since - size)}>Previous</button>
        <button disabled={pending || page.until === range.through} onClick={() => showPage(page.until)}>Next</button>
      </div>}
    </dialog>
  </>;
}

function outcome(ball) {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return 'Wd';
  if (ball.extraType === 'no_ball') return 'Nb';
  return ball.totalRuns;
}

function ballKind(ball) {
  if (ball.isWicket) return 'wicket';
  if (ball.extraType !== 'none') return 'extra';
  if (ball.boundary) return 'boundary';
  return 'ordinary';
}

function overGroups(balls) {
  const groups = [];
  for (const ball of balls) {
    const key = [ball.cycleId, ball.innings, ball.over].join(':');
    if (groups.at(-1)?.key !== key) groups.push({ key, deliveries: [] });
    groups.at(-1).deliveries.push(ball);
  }
  return groups;
}

const filters = {
  All: () => true,
  Highlights: ball => ball.isWicket || Boolean(ball.boundary),
  Wickets: ball => ball.isWicket,
  Fours: ball => ball.boundary === 4,
  Sixes: ball => ball.boundary === 6,
  Overs: ball => ball.overCompleted,
  Innings: ball => ball.inningsCompleted,
};

function OverStrip({ deliveries, remaining = 0 }) {
  return <div className="over-strip" aria-label="Over outcomes, oldest first">
    {[...deliveries].reverse().map(ball => {
      const label = ball.isWicket ? 'Wicket' : ball.extraType === 'wide' ? 'Wide'
        : ball.extraType === 'no_ball' ? 'No-ball' : ball.totalRuns + ' runs';
      return <span key={ball.seq} data-kind={ballKind(ball)} aria-label={label}>{outcome(ball)}</span>;
    })}
    {Array.from({ length: remaining }, (_, i) => <span key={i} className="pending-ball" aria-hidden="true">·</span>)}
  </div>;
}

function BallTracker({ match, balls }) {
  if (!match.score) return null;
  const current = balls.filter(ball => ball.cycleId === match.cycleId && ball.innings === match.innings);
  const last = current[0];
  const finished = match.status === 'finished' || last?.inningsCompleted;
  const over = finished && last ? last.over : Math.min(20, Math.floor(match.score.legalBalls / 6) + 1);
  const deliveries = current.filter(ball => ball.over === over);
  const runs = deliveries.reduce((sum, ball) => sum + ball.totalRuns, 0);
  const wickets = deliveries.filter(ball => ball.isWicket).length;
  const remaining = finished ? 0 : 6 - deliveries.filter(ball => ball.isLegal).length;
  const missingHistory = match.lastSeq > 0 && balls[0]?.seq !== match.lastSeq;
  const loading = missingHistory || (deliveries.length > 0 && deliveries.at(-1).deliveryInOver !== 1);
  return <section className="tracker" aria-label="Ball tracker">
    <div className="tracker-copy">
      <h2>Ball tracker</h2>
      <strong>Over {over}</strong>
      <span>{loading ? 'Loading…' : `${runs} ${runs === 1 ? 'run' : 'runs'} · ${wickets} ${wickets === 1 ? 'wkt' : 'wkts'}`}</span>
    </div>
    {!loading && <OverStrip deliveries={deliveries} remaining={remaining} />}
  </section>;
}

export function Feed({ data: { match, balls, commentary, card, loadOlder, hasOlder } }) {
  const [filter, setFilter] = useState('All');
  const names = new Map(card?.innings.flatMap(i => i.players.map(p => [p.id, p.name])));
  const summaries = filter === 'Overs' || filter === 'Innings';
  const groups = overGroups(balls).filter(group => group.deliveries.some(filters[filter]));
  return <>
    <BallTracker match={match} balls={balls} />
    <h2 className="cricket-heading icon-heading"><Icon name="feed" />Ball by ball</h2>
    <div className="feed-filters" role="group" aria-label="Filter deliveries">
      {Object.keys(filters).map(name => <button key={name} aria-pressed={filter === name}
        onClick={event => {
          setFilter(name);
          event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }}>{name}</button>)}
    </div>
    {!balls.length && <p>No deliveries yet.</p>}
    {balls.length > 0 && !groups.length && <p>No {filter.toLowerCase()} in the loaded deliveries.</p>}
    {groups.map(({ key, deliveries }) => {
      const latest = deliveries[0];
      const complete = latest.overCompleted && deliveries.at(-1).deliveryInOver === 1;
      return <section className="over-block" key={key} aria-label={'Innings ' + latest.innings + ', over ' + latest.over}>
        <div className="over-header">
          <div><h3>{filter === 'Innings' ? 'Innings ' + latest.innings : 'Over ' + latest.over}</h3>
            <small>{filter === 'Innings' ? latest.score.overs + ' overs' : 'Innings ' + latest.innings}</small></div>
          <div className="over-score"><strong>{latest.score.runs}/{latest.score.wickets}</strong>
            {complete && filter !== 'Innings' && <small>{deliveries.reduce((runs, ball) => runs + ball.totalRuns, 0)} runs in over</small>}
          </div>
        </div>
        {complete && filter !== 'Innings' && <OverStrip deliveries={deliveries} />}
        {!summaries && <ol className="feed">{deliveries.filter(filters[filter]).map(ball => {
          const line = commentary[ball.seq];
          const kind = ballKind(ball);
          return <li key={ball.seq} data-kind={kind}>
            <div className="delivery-marker">
              <span className="ball" data-kind={kind}>{outcome(ball)}</span>
              <small>{ball.score.overs}<span className="divider"> · </span><span className="seq">#{ball.seq}</span></small>
            </div>
            <div className="delivery-copy">
              <div className="delivery"><strong>{names.get(ball.bowlerId) ?? 'Bowler'} to {names.get(ball.batterId) ?? 'batter'}</strong></div>
              <p>{line?.text ?? (ball.isWicket ? 'Wicket' : ball.totalRuns + (ball.totalRuns === 1 ? ' run' : ' runs'))}</p>
              <small className="commentary-label" data-ai={line?.source === 'ai'}>
                {line?.source === 'ai' ? 'AI commentary' : line ? 'Score update' : 'Commentary pending'}
              </small>
            </div>
          </li>;
        })}</ol>}
      </section>;
    })}
    {hasOlder && <button onClick={loadOlder}>Older deliveries</button>}
  </>;
}

export function Scorecard({ data: { card, match } }) {
  if (!card?.innings.length) return <p>Scorecard unavailable until play begins.</p>;
  return <>
    <h2 className="cricket-heading icon-heading"><Icon name="score" />Scorecard</h2>
    {card.innings.map(innings => {
      const team = match.teams.find(t => t.id === innings.battingTeamId);
      const current = innings.number === match.innings;
      const batting = innings.players.filter(p => p.teamId === innings.battingTeamId);
      const bowling = innings.players.filter(p => p.teamId === innings.bowlingTeamId && (p.bowlingLegalBalls || p.runsConceded || p.wickets));
      const atCrease = p => current && match.status === 'live' && [match.strikerId, match.nonStrikerId].includes(p.id);
      const batted = p => p.isOut || p.ballsFaced > 0 || p.batRuns > 0 || atCrease(p);
      const waiting = batting.filter(p => !batted(p));
      return <section key={innings.number} className="innings">
        <div className="innings-header">
          <div className="innings-team"><TeamBadge team={team} /><div>
            <small>Innings {innings.number}</small><h3>{team?.name ?? 'Batting team'}</h3>
          </div></div>
          {current && match.score && <div className="over-score">
            <strong>{match.score.runs}/{match.score.wickets}</strong><small>{match.score.overs} overs</small>
          </div>}
        </div>
        <table className="cricket-table"><thead><tr><th scope="col">Batting</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th><th scope="col">SR</th></tr></thead>
          <tbody>{batting.filter(batted).map(p => <tr key={p.id} data-active={atCrease(p)}>
            <th scope="row">{p.name}<small className="player-status">{p.isOut ? 'Out' : atCrease(p) ? 'At crease' : 'Not out'}</small></th>
            <td className="key-stat">{p.batRuns}</td><td>{p.ballsFaced}</td><td>{p.fours}</td><td>{p.sixes}</td>
            <td>{p.ballsFaced ? (100 * p.batRuns / p.ballsFaced).toFixed(1) : '–'}</td>
          </tr>)}</tbody>
          {current && match.score && <tfoot><tr><th scope="row">Extras</th><td>{match.score.extras}</td><td colSpan={4}></td></tr></tfoot>}
        </table>
        {waiting.length > 0 && <p className="waiting-batters"><strong>Yet to bat</strong> {waiting.map(p => p.name).join(', ')}</p>}
        {bowling.length > 0 && <table className="cricket-table"><thead><tr><th scope="col">Bowling</th><th scope="col">O</th><th scope="col">R</th><th scope="col">W</th><th scope="col">Econ</th></tr></thead>
          <tbody>{bowling.map(p => <tr key={p.id} data-active={current && match.status === 'live' && p.id === match.bowlerId}><th scope="row">{p.name}</th>
            <td>{Math.floor(p.bowlingLegalBalls / 6)}.{p.bowlingLegalBalls % 6}</td>
            <td>{p.runsConceded}</td><td className="key-stat">{p.wickets}</td>
            <td>{p.bowlingLegalBalls ? (6 * p.runsConceded / p.bowlingLegalBalls).toFixed(2) : '–'}</td>
          </tr>)}</tbody></table>}
      </section>;
    })}
  </>;
}
export function Highlights({ data }) {
  if (data.summariesLoading) return <p role="status">Loading innings highlights…</p>;
  if (data.summariesError) return <p role="status">Innings highlights are currently unavailable.</p>;
  if (!data.summaries.length) return null;
  return <section className="results" aria-label="Innings highlights">
    <h2 className="icon-heading"><Icon name="history" />Innings highlights</h2>
    {data.summaries.map(summary => <details className="answer" key={summary.cycleId + ':' + summary.innings}>
      <summary>Match {summary.cycleNo} · Innings {summary.innings} · {summary.source === 'ai' ? 'AI selected' : 'Fallback facts'}</summary>
      <ol>{summary.highlights.map(item => <li key={item.id}>
        <p>{item.text}</p><small>Evidence: balls {item.sourceSeqs.join(', ')}</small>
      </li>)}</ol>
    </details>)}
  </section>;
}
