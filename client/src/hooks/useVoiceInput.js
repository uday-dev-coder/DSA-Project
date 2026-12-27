import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Browser Web Speech API wrapper for hands-free campus search & AI queries.
 */
export function useVoiceInput({ lang = 'en-IN', onTranscript } = {}) {
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const supported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors if recognition already ended
    }
    setListening(false);
  }, []);

  const startListening = useCallback(() => {
    if (!supported) {
      setVoiceError('Voice search is not supported in this browser.');
      return;
    }
    setVoiceError('');
    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore abort errors
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = (ev) => {
      setListening(false);
      if (ev.error === 'not-allowed') {
        setVoiceError('Microphone permission denied.');
      } else if (ev.error !== 'aborted' && ev.error !== 'no-speech') {
        setVoiceError(`Voice error: ${ev.error}`);
      }
    };
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript?.trim();
      if (text) {
        onTranscriptRef.current?.(text);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch (err) {
      setListening(false);
      setVoiceError(err.message || 'Could not start voice recognition.');
    }
  }, [lang, supported]);

  const toggleListening = useCallback(() => {
    if (listening) {
      stopListening();
    } else {
      startListening();
    }
  }, [listening, startListening, stopListening]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  return {
    supported,
    listening,
    voiceError,
    startListening,
    stopListening,
    toggleListening
  };
}
