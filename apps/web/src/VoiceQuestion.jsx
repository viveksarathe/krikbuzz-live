import { useEffect, useRef, useState } from 'react';

export function VoiceQuestion({ onTranscript }) {
  const active = useRef(null);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState('');
  const Recognition = window.isSecureContext && (window.SpeechRecognition ?? window.webkitSpeechRecognition);

  useEffect(() => () => {
    const speech = active.current;
    active.current = null;
    speech?.abort();
  }, []);

  function cancel() {
    const speech = active.current;
    active.current = null;
    speech?.abort();
    setListening(false);
    setMessage('Voice input cancelled.');
  }

  function listen() {
    if (active.current || !Recognition) return;
    let speech;
    const finish = message => {
      if (active.current !== speech) return;
      active.current = null;
      setListening(false);
      setMessage(message);
    };
    try {
      speech = new Recognition();
      active.current = speech;
      speech.lang = 'en-IN';
      speech.continuous = false;
      speech.interimResults = false;
      speech.onresult = event => {
        if (active.current !== speech) return;
        const text = Array.from(event.results)
          .filter(result => result.isFinal)
          .map(result => result[0]?.transcript ?? '')
          .join(' ').trim().slice(0, 300).toWellFormed();
        if (!text) return;
        onTranscript(text);
        finish('Transcript ready. Edit it or submit your question.');
        speech.abort();
      };
      speech.onend = () => finish('No speech was captured. Try again or type your question.');
      speech.onerror = ({ error }) => finish(
        error === 'not-allowed' || error === 'service-not-allowed'
          ? 'Microphone access was blocked. You can still type your question.'
          : error === 'no-speech' ? 'No speech was captured. Try again or type your question.'
            : 'Voice input is unavailable. You can still type your question.');
      speech.start();
      setListening(true);
      setMessage('Listening…');
    } catch {
      active.current = null;
      setListening(false);
      setMessage('Voice input could not start. You can still type your question.');
    }
  }

  if (!Recognition) return <small>Voice input is unavailable in this browser.</small>;
  return <div className="voice-question">
    <button type="button" onClick={listening ? cancel : listen}>
      {listening ? 'Cancel voice input' : 'Use microphone'}
    </button>
    <small>Your browser may send audio to its speech service.</small>
    {message && <p role="status">{message}</p>}
  </div>;
}
