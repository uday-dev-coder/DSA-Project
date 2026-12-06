import { useCallback, useEffect, useState } from 'react';

export function useSpeechGuidance() {
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const speak = useCallback(
    (text) => {
      if (!supported || !voiceEnabled || !text) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.0;
        utterance.pitch = 1.0;
        utterance.lang = 'en-IN';
        window.speechSynthesis.speak(utterance);
      } catch {
        // Ignore browser speech synthesis restriction errors
      }
    },
    [supported, voiceEnabled]
  );

  const stopSpeaking = useCallback(() => {
    if (supported) {
      window.speechSynthesis.cancel();
    }
  }, [supported]);

  useEffect(() => stopSpeaking, [stopSpeaking]);

  return { voiceEnabled, setVoiceEnabled, speak, stopSpeaking, supported };
}
