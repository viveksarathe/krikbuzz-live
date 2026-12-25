import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { request } from './api.js';
import { useMatch } from './useMatch.js';
import { Feed, Highlights, Scorecard, Scoreboard } from './Score.jsx';
import { Account, FanPanel, Rankings } from './Fan.jsx';

const views = ['Feed', 'Scorecard', 'Predict', 'Chat', 'Ask'];

function MatchCentre({ id, session, signIn }) {
  const [view, setView] = useState('Feed');
  const data = useMatch(id, session, view);
  const { match, connection, error, refresh, leaderboard } = data;
  if (!match) return error
    ? <div className="notice" role="alert">{error.message} <button onClick={refresh}>Try again</button></div>
    : <p role="status">Loading match…</p>;

  return <>
    <Scoreboard match={match} connection={connection} session={session} refresh={refresh} />
    {error && <div className="notice" role="alert">{error.message} <button onClick={data.retry}>Retry</button></div>}
    <nav aria-label="Match sections">
      {views.map(name => <button key={name} aria-pressed={view === name} onClick={() => setView(name)}>{name}</button>)}
    </nav>
    <div className="columns">
      <section className="panel" aria-label={view}>
        {view === 'Feed' && <Feed data={data} />}
        {view === 'Scorecard' && <><Scorecard data={data} /><Highlights data={data} /></>}
        {['Predict', 'Chat', 'Ask'].includes(view) &&
          <FanPanel key={view + (session?.user.id ?? '')} {...{ view, session, signIn, data }} />}
      </section>
      <aside className="panel">
        <Rankings rows={leaderboard} />
      </aside>
    </div>
  </>;
}

export default function App() {
  const [session, setSession] = useState(null);
  const [account, setAccount] = useState(false);
  const [selected, setSelected] = useState(null);
  const list = useQuery({ queryKey: ['matches'], queryFn: ({ signal }) => request('/api/matches', { signal }) });
  const matches = list.data?.matches ?? [];
  const id = selected ?? matches[0]?.id;
  return <div className="shell">
    <a className="skip" href="#match">Skip to match</a>
    <header>
      <h1><span className="mark" aria-hidden="true">K</span><span>Krikbuzz Live</span></h1>
      {session ? <div className="account"><span>{session.user.name}</span>
        <button onClick={() => setSession(null)}>Sign out</button></div>
        : <button aria-expanded={account} onClick={() => setAccount(!account)}>Sign in</button>}
    </header>
    {account && !session && <Account onSuccess={value => { setSession(value); setAccount(false); }}
      close={() => setAccount(false)} />}
    <main id="match">
      {matches.length > 1 && <label>Match<select value={id} onChange={event => setSelected(event.target.value)}>
        {matches.map(item => <option key={item.id} value={item.id}>{item.teams.map(t => t.name).join(' vs ')}</option>)}
      </select></label>}
      {id ? <MatchCentre key={id} id={id} session={session} signIn={() => setAccount(true)} />
        : list.error ? <div role="alert" className="notice">{list.error.message} <button onClick={() => list.refetch()}>Try again</button></div>
          : <p role="status">{list.isPending ? 'Loading matches…' : 'No matches available.'}</p>}
    </main>
  </div>;
}
