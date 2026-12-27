import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Icon } from './Icon.jsx';
import { request } from './api.js';

const path = '/api/matches/demo/notifications';

function applicationKey(encoded) {
  const base64 = encoded.replaceAll('-', '+').replaceAll('_', '/') + '=';
  return Uint8Array.from(atob(base64), value => value.charCodeAt(0));
}

export function WicketAlerts({ session }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const supported = import.meta.env.PROD && window.isSecureContext &&
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const setup = useQuery({
    queryKey: ['wicket-alerts', session.user.id],
    queryFn: ({ signal }) => request(path, { signal, token: session.token }),
    enabled: supported,
    retry: false,
  });
  if (!setup.data?.publicKey) return null;

  async function change(enable) {
    setBusy(true);
    setMessage('');
    try {
      if (enable && await Notification.requestPermission() !== 'granted') {
        setMessage('Notifications are blocked in this browser.');
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration?.active) throw new Error('Reload the app once to finish installing notifications.');
      let device = await registration.pushManager.getSubscription();
      if (enable) {
        const prior = device;
        device ??= await registration.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: applicationKey(setup.data.publicKey),
        });
        const { endpoint, keys } = device.toJSON();
        try {
          await request(path, { token: session.token, body: { endpoint, keys } });
        } catch (error) {
          if (!prior) await device.unsubscribe().catch(() => {});
          throw error;
        }
        setMessage('Wicket alerts enabled for this browser.');
      } else {
        if (device) {
          await request(path + '/unsubscribe', { token: session.token, body: { endpoint: device.endpoint } });
          await device.unsubscribe();
        }
        setMessage('Wicket alerts are off for this browser.');
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="results" aria-label="Wicket alerts">
    <h2 className="icon-heading"><Icon name="bell" />Wicket alerts</h2>
    <div className="actions">
      <button disabled={busy} onClick={() => change(true)}>Enable wicket alerts</button>
      <button disabled={busy} onClick={() => change(false)}>Turn off alerts</button>
    </div>
    {message && <p role="status">{message}</p>}
  </section>;
}
