import { Icon } from './Icon.jsx';
import { useEffect, useRef, useState } from 'react';
import { request } from './api.js';
import { VoiceQuestion } from './VoiceQuestion.jsx';

export function Account({ onSuccess, close }) {
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const email = useRef(null);
  useEffect(() => { email.current?.focus(); }, []);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const body = Object.fromEntries(new FormData(event.currentTarget));
    try {
      onSuccess(await request('/api/auth/' + (signup ? 'signup' : 'login'), { body }));
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }
  return <form className="panel auth" onSubmit={submit}>
    <h2>{signup ? 'Join the match' : 'Welcome back'}</h2>
    {signup && <label>Name<input name="name" autoComplete="name" maxLength={80} required /></label>}
    <label>Email<input ref={email} name="email" type="email" autoComplete="email" spellCheck={false} required /></label>
    <label>Password<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'}
      minLength={8} required /></label>
    <div className="actions">
      <button className="primary" disabled={busy}>{signup ? 'Create account' : 'Sign in'}</button>
      <button type="button" disabled={busy} onClick={() => { setSignup(!signup); setError(''); }}>
        {signup ? 'Use existing account' : 'Create account'}
      </button>
      <button type="button" disabled={busy} onClick={close}>Close</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </form>;
}

export function Rankings({ rows }) {
  return <>
    <h2 className="icon-heading"><Icon name="rankings" />Leaderboard</h2>
    {rows.length ? <table>
      <thead><tr><th>Fan</th><th>Rank</th><th>Points</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.userId}><th scope="row">{row.name}</th><td>{row.rank}</td><td>{row.points}</td></tr>)}</tbody>
    </table> : <p>Rankings appear after the first scored prediction.</p>}
  </>;
}

function PredictionChoices({ match, submit, busy }) {
  const [choice, setChoice] = useState(null);
  const focusTarget = useRef(null);
  useEffect(() => {
    if (choice) focusTarget.current?.focus();
  }, [choice]);
  const { innings, predictionOver: over, cycleId } = match;
  const bucket = choice?.bucket;
  if (choice?.confirming) return <>
    <p>Confirm your choice before the first delivery. You can’t change it after submitting.</p>
    <div className="actions">
      <button ref={focusTarget} className="primary" disabled={busy}
        onClick={() => submit('predictions', { innings, over, cycleId, bucket })}>
        Confirm {bucket.replace('-', '–')} runs
      </button>
      <button disabled={busy} onClick={() => setChoice({ bucket, confirming: false })}>Change</button>
    </div>
  </>;
  return <>
    <p>Choose a run range. Predictions close on the first delivery, including a wide.</p>
    <div className="actions">
      {['0-5', '6-10', '11+'].map(range => <button key={range} className="primary"
        ref={range === bucket ? focusTarget : null}
        disabled={busy} onClick={() => setChoice({ bucket: range, confirming: true })}>{range.replace('-', '–')}</button>)}
    </div>
  </>;
}

function Prediction({ data, submit, busy }) {
  const { match, predictions } = data;
  const over = match.predictionOver;
  const guess = predictions.find(p => p.innings === match.innings && p.over === over);
  const total = predictions.reduce((sum, p) => sum + (p.points ?? 0), 0);
  return <>
    <h2>Predict the next over</h2>
    <p>{over ? 'Innings ' + match.innings + ' · Over ' + over : 'No open prediction window.'}</p>
    {guess ? <p role="status">Submitted · {guess.bucket.replace('-', '–')} runs</p>
      : over && <PredictionChoices key={match.cycleId + ':' + match.innings + ':' + over}
        {...{ match, submit, busy }} />}
    <p>Exact range earns 10 points, adjacent range earns 3, otherwise 0.</p>
    {predictions.length > 0 && <section className="results" aria-label="My predictions">
      <h2>My predictions <span aria-live="polite">{total} points</span></h2>
      <table>
        <thead><tr><th>Innings</th><th>Over</th><th>My guess</th><th>Actual runs</th><th>Points</th></tr></thead>
        <tbody>{predictions.toReversed().map(p => <tr key={p.id}>
          <td>{p.innings}</td><td>{p.over}</td><td>{p.bucket.replace('-', '–')}</td>
          {p.status === 'scored' ? <><td>{p.actualRuns ?? p.actualBucket}</td><td><strong>{p.points}</strong></td></>
            : <td colSpan={2}>{p.status === 'pending' ? 'Waiting for the over to finish' : 'Cancelled'}</td>}
        </tr>)}</tbody>
      </table>
    </section>}
  </>;
}

function Answer({ result }) {
  if (!result) return null;
  return <div className="answer" aria-live="polite">
    <p className={result.breakdown?.length ? 'answer-total' : undefined}>{result.heading ?? result.answer}</p>
    {result.breakdown?.length > 0 && <dl className="answer-breakdown">
      {result.breakdown.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
    </dl>}
    {result.evidence.length > 0 && <details>
      <summary>Evidence through ball {result.asOfSeq}</summary>
      {result.evidence.map((item, index) => <p key={index}>
        {item.name ?? item.metric?.replaceAll('_', ' ') ?? 'Innings ' + item.innings} · {item.value ?? item.totalRuns ?? item.runs}
        {' · Balls '}{item.sourceSeqs.join(', ')}
      </p>)}
    </details>}
  </div>;
}

export function FanPanel({ view, data, session, signIn }) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState(null);
  const fan = session?.user.role === 'fan';
  const chat = view === 'Chat';
  const inputLabel = chat ? 'Message' : 'Question';
  async function submit(path, body) {
    setBusy(true);
    setError('');
    setAnswer(null);
    try {
      const result = await request('/api/matches/' + encodeURIComponent(data.match.id) + '/' + path,
        { token: session.token, body });
      if (path === 'ask') setAnswer({ ...result, question: body.question });
      else {
        setText('');
        await data.refresh();
      }
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }
  return <>
    {view !== 'Predict' && <h2 className="icon-heading"><Icon name={chat ? 'chat' : 'ask'} />{chat ? 'Match chat' : 'Ask about the match'}</h2>}
    {!fan ? <p>{session ? 'This feature is available to fans.' :
      <button onClick={signIn}>Sign in to {chat ? 'chat' : view === 'Ask' ? 'ask a question' : 'predict'}</button>}</p>
      : view === 'Predict' ? <Prediction {...{ data, submit, busy }} />
        : <form onSubmit={event => {
          event.preventDefault();
          submit(chat ? 'chat' : 'ask', chat ? { text } : { question: text });
        }}>
          <label>{inputLabel}<input name={inputLabel.toLowerCase()} autoComplete="off" placeholder={chat ? undefined : "Try: Who is the top scorer?"} value={text}
            maxLength={300} required onChange={event => setText(event.target.value)} /></label>
          <button className="primary" disabled={busy || !text.trim()}>{chat ? 'Send' : 'Ask the Match'}</button>
          {!chat && !busy && <VoiceQuestion onTranscript={setText} />}
        </form>}
    {busy && <p role="status">Sending…</p>}
    {error && <p role="alert">{error}</p>}
    {chat && <ul className="messages">{data.messages.map(message => <li key={message.id}>
      <strong>{message.name}</strong><p>{message.text}</p>
    </li>)}</ul>}
    {chat && !data.messages.length && <p>No messages yet.</p>}
    <Answer result={fan && view === 'Ask' && answer?.question === text ? answer : null} />
  </>;
}
