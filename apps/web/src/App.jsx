import { useEffect, useState } from 'react';

export default function App() {
  const [status, setStatus] = useState('checking');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal })
      .then(async response => {
        if (!response.ok || (await response.json()).status !== 'ok') throw new Error('Invalid health response');
        setStatus('connected');
      })
      .catch(error => { if (error.name !== 'AbortError') setStatus('unavailable'); });
    return () => controller.abort();
  }, [attempt]);
  const messages = { checking: 'Checking API…', connected: 'API connected', unavailable: 'API unavailable' };
  return (
    <main className="shell">
      <header className="brand"><span className="brand-mark" aria-hidden="true">K</span> Krikbuzz Live</header>
      <section className="panel">
        <h1>Development setup</h1>
        <p>The match simulator and live scores will be added in the next milestones.</p>
        <div className="status" role="status"><span className={'dot ' + status} aria-hidden="true" />{messages[status]}</div>
        <button onClick={() => { setStatus('checking'); setAttempt(n => n + 1); }} disabled={status === 'checking'}>Check again</button>
      </section>
    </main>
  );
}
