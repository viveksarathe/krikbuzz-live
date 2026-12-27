import { useEffect, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { request } from './api.js';
import { useMatch } from './useMatch.js';
import { Feed, Highlights, Scorecard, Scoreboard } from './Score.jsx';
import { Account, FanPanel, Rankings } from './Fan.jsx';
import { loadScorecard, saveScorecard } from './offline.js';
import { loadSession, storeSession, sessionKey } from './session.js';
import { InstallApp } from './InstallApp.jsx';
import { Icon } from './Icon.jsx';
import { WicketAlerts } from './WicketAlerts.jsx';

const views = { Feed: 'feed', Scorecard: 'score', Predict: 'trophy', Chat: 'chat', Ask: 'ask' };

function subscribeOnline(change) {
  window.addEventListener('online', change);
  window.addEventListener('offline', change);
  return () => {
    window.removeEventListener('online', change);
    window.removeEventListener('offline', change);
  };
}

function OfflineScorecard({ retry }) {
  const snapshot = loadScorecard();
  return <div className="shell">
    <header><h1>Krikbuzz Live</h1></header>
    <main className="panel">
      <h2>Offline scorecard</h2>
      {retry && <p>Live match is temporarily unavailable. <button onClick={retry}>Try again</button></p>}
      {snapshot ? <>
        <p role="status">Saved through ball {snapshot.card.lastSeq} · Last updated {new Date(snapshot.savedAt).toLocaleString()}</p>
        <Scorecard data={{ match: { teams: snapshot.teams }, card: snapshot.card }} />
      </> : <p role="status">No saved scorecard. Open a scorecard while online to save it for later.</p>}
    </main>
  </div>;
}

function MatchCentre({ id, session, signIn }) {
  const [view, setView] = useState('Feed');
  const data = useMatch(id, session, view);
  const { match, connection, error, refresh, leaderboard, card } = data;
  useEffect(() => {
    if (import.meta.env.PROD && view === 'Scorecard' && match && card) saveScorecard(match, card);
  }, [view, match, card]);
  if (!match) return error
    ? <div className="notice" role="alert">{error.message} <button onClick={refresh}>Try again</button></div>
    : <p role="status">Loading match…</p>;

  return <>
    <Scoreboard match={match} connection={connection} recovered={data.recovered} recovery={data.recovery}
      commentary={data.commentary} session={session} refresh={refresh} balls={data.balls} />
    {error && <div className="notice" role="alert">{error.message} <button onClick={data.retry}>Retry</button></div>}
    <nav aria-label="Match sections">
      {Object.entries(views).map(([name, icon]) => <button key={name} aria-pressed={view === name}
        onClick={() => setView(name)}><Icon name={icon} />{name}</button>)}
    </nav>
    <div className="columns">
      <section className="panel" aria-label={view}>
        {view === 'Feed' && <Feed data={data} />}
        {view === 'Scorecard' && <><Scorecard data={data} /><Highlights data={data} /></>}
        {['Predict', 'Chat', 'Ask'].includes(view) &&
          <FanPanel key={view + (session?.user.id ?? '')} {...{ view, session, signIn, data }} />}
      </section>
      <aside className="match-sidebar" aria-label="Match sidebar">
        <section className="panel" aria-label="Leaderboard">
          <Rankings rows={leaderboard} />
          {id === 'demo' && session?.user.role === 'fan' && <WicketAlerts key={session.user.id} session={session} />}
        </section>
        {view === 'Feed' && <section className="panel" aria-label="Ask AI">
          <FanPanel key={session?.user.id ?? 'guest'} view="Ask" {...{ session, signIn, data }} />
        </section>}
      </aside>
    </div>
  </>;
}

export default function App() {
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const [session, setSession] = useState(loadSession);
  function updateSession(value) {
    storeSession(value);
    setSession(value);
  }
  useEffect(() => {
    function onExpired(event) {
      if (event.detail === session?.token) updateSession(null);
    }
    function syncSession(event) {
      if (event && event.key !== sessionKey && event.key !== null) return;
      if (session?.user.role !== 'admin') setSession(loadSession());
    }
    window.addEventListener('storage', syncSession);
    window.addEventListener('pageshow', syncSession);
    window.addEventListener('krikbuzz:session-expired', onExpired);
    return () => {
      window.removeEventListener('storage', syncSession);
      window.removeEventListener('pageshow', syncSession);
      window.removeEventListener('krikbuzz:session-expired', onExpired);
    };
  }, [session?.token, session?.user.role]);
  const [account, setAccount] = useState(false);
  const [selected, setSelected] = useState(null);
  const list = useQuery({ queryKey: ['matches'], enabled: online, queryFn: ({ signal }) => request('/api/matches', { signal }) });
  const matches = list.data?.matches ?? [];
  const id = selected ?? matches[0]?.id;
  if (import.meta.env.PROD && !list.data && (!online || list.error)) {
    return <OfflineScorecard retry={online ? list.refetch : undefined} />;
  }
  return <div className="shell">
    <a className="skip" href="#match">Skip to match</a>
    <header className="site-header">
      <h1><img className="brand-mark" src="/krikbuzz-mark.svg" alt="" width="38" height="38" /><span>Krikbuzz Live</span></h1>
      <div className="header-actions">
        <InstallApp />
        {session ? <div className="account"><span>{session.user.name}</span>
          <button className="icon-control" onClick={() => updateSession(null)}><Icon name="signOut" />Sign out</button></div>
          : <button className="icon-control" aria-expanded={account} onClick={() => setAccount(!account)}><Icon name="signIn" />Sign in</button>}
      </div>
    </header>
    {account && !session && <Account onSuccess={value => { updateSession(value); setAccount(false); }}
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
