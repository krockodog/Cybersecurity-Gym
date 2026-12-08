import { useCallback, useEffect, useRef, useState } from 'react';

interface TTSState {
  speaking: boolean;
  loading: boolean;
}

const PREFERRED_LANG = 'de';
const SPEECH_RATE = 0.9;
const CHROME_KEEPALIVE_MS = 10_000;

/**
 * Text-to-speech via the browser Web Speech API.
 * A German voice is preferred. When the browser exposes several, `professorId`
 * picks among them. Otherwise the browser default voice is used.
 */
export function useTTS(professorId?: string) {
  const [state, setState] = useState<TTSState>({
    speaking: false,
    loading: false,
  });

  const requestIdRef = useRef(0);
  const keepAliveRef = useRef<number | null>(null);

  const clearKeepAlive = useCallback(() => {
    if (keepAliveRef.current !== null) {
      window.clearInterval(keepAliveRef.current);
      keepAliveRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    requestIdRef.current += 1;
    clearKeepAlive();
    if (isSpeechSynthesisAvailable()) {
      window.speechSynthesis.cancel();
    }
    setState({ speaking: false, loading: false });
  }, [clearKeepAlive]);

  useEffect(() => {
    if (!isSpeechSynthesisAvailable()) return;

    const synth = window.speechSynthesis;
    // Chrome leaves getVoices() empty until this event has fired at least once.
    const primeVoices = () => {
      synth.getVoices();
    };
    primeVoices();
    synth.addEventListener('voiceschanged', primeVoices);

    return () => {
      synth.removeEventListener('voiceschanged', primeVoices);
      requestIdRef.current += 1;
      if (keepAliveRef.current !== null) {
        window.clearInterval(keepAliveRef.current);
        keepAliveRef.current = null;
      }
      synth.cancel();
    };
  }, []);

  const speak = useCallback(
    (text: string): Promise<void> => {
      const trimmed = text.trim();
      if (!trimmed) return Promise.resolve();

      if (!isSpeechSynthesisAvailable()) {
        console.warn('[useTTS] speechSynthesis is not available in this browser.');
        setState({ speaking: false, loading: false });
        return Promise.resolve();
      }

      const synth = window.speechSynthesis;
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      clearKeepAlive();
      synth.cancel();
      setState({ speaking: false, loading: true });

      const utterance = new SpeechSynthesisUtterance(trimmed);
      const voice = selectVoice(synth.getVoices(), professorId);
      if (voice) {
        try {
          utterance.voice = voice;
          utterance.lang = voice.lang || 'de-DE';
        } catch (error) {
          console.warn('[useTTS] Selected voice could not be applied:', error);
          utterance.lang = 'de-DE';
        }
      } else {
        utterance.lang = 'de-DE';
      }
      utterance.rate = SPEECH_RATE;
      utterance.pitch = 1;
      utterance.volume = 1;

      utterance.onstart = () => {
        if (requestId !== requestIdRef.current) return;
        setState({ speaking: true, loading: false });
        keepAliveRef.current = window.setInterval(() => {
          if (requestId !== requestIdRef.current) return;
          if (!window.speechSynthesis.speaking) return;
          // Chrome stops long utterances after about 15s unless playback is nudged.
          window.speechSynthesis.pause();
          window.speechSynthesis.resume();
        }, CHROME_KEEPALIVE_MS);
      };

      utterance.onend = () => {
        if (requestId !== requestIdRef.current) return;
        clearKeepAlive();
        setState({ speaking: false, loading: false });
      };

      utterance.onerror = (event) => {
        if (requestId !== requestIdRef.current) return;
        clearKeepAlive();
        setState({ speaking: false, loading: false });
        if (event.error !== 'canceled' && event.error !== 'interrupted') {
          console.warn('[useTTS] speechSynthesis error:', event.error);
        }
      };

      // cancel() and speak() in the same turn are dropped by Chrome.
      window.setTimeout(() => {
        if (requestId !== requestIdRef.current) return;
        try {
          synth.speak(utterance);
        } catch (error) {
          if (requestId !== requestIdRef.current) return;
          clearKeepAlive();
          setState({ speaking: false, loading: false });
          console.warn('[useTTS] Failed to start speechSynthesis:', error);
          return;
        }

        window.setTimeout(() => {
          if (requestId !== requestIdRef.current) return;
          if (synth.speaking || synth.pending) {
            setState((current) =>
              current.speaking ? current : { speaking: true, loading: false },
            );
            return;
          }
          setState((current) => {
            if (!current.loading) return current;
            console.warn('[useTTS] speechSynthesis did not start.');
            return { speaking: false, loading: false };
          });
        }, 1000);
      }, 0);

      return Promise.resolve();
    },
    [clearKeepAlive, professorId],
  );

  return {
    speaking: state.speaking,
    loading: state.loading,
    speak,
    stop,
  };
}

function isSpeechSynthesisAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

function selectVoice(
  voices: SpeechSynthesisVoice[],
  professorId?: string,
): SpeechSynthesisVoice | null {
  const lang = (voice: SpeechSynthesisVoice) => voice.lang.toLowerCase().replace('_', '-');
  const german = voices.filter((voice) => lang(voice).startsWith(PREFERRED_LANG));
  if (german.length > 0) {
    if (!professorId || german.length === 1) {
      return german.find((voice) => voice.default) ?? german[0];
    }
    return german[stableIndex(professorId, german.length)];
  }
  return voices.find((voice) => voice.default) ?? voices[0] ?? null;
}

function stableIndex(value: string, length: number): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash + value.charCodeAt(i)) >>> 0;
  }
  return hash % length;
}
