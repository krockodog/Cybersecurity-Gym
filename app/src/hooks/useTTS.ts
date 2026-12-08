import { useCallback, useEffect, useRef, useState } from 'react';

interface TTSState {
  speaking: boolean;
  loading: boolean;
}

const PREFERRED_LANG = 'de';
const SPEECH_RATE = 0.9;
const CHROME_KEEPALIVE_MS = 10_000;
const START_WATCHDOG_MS = 1_000;

/** Latest speak() across every useTTS instance. speechSynthesis itself is global. */
let activeSpeakToken = 0;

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
  const watchdogRef = useRef<number | null>(null);
  const ownedTokenRef = useRef(0);

  const clearKeepAlive = useCallback(() => {
    if (keepAliveRef.current !== null) {
      window.clearInterval(keepAliveRef.current);
      keepAliveRef.current = null;
    }
  }, []);

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current !== null) {
      window.clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
  }, []);

  const cancelIfOwner = useCallback(() => {
    const owned = ownedTokenRef.current;
    if (owned === 0 || owned !== activeSpeakToken) return;
    activeSpeakToken += 1;
    ownedTokenRef.current = 0;
    if (isSpeechSynthesisAvailable()) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const stop = useCallback(() => {
    requestIdRef.current += 1;
    clearWatchdog();
    clearKeepAlive();
    cancelIfOwner();
    setState({ speaking: false, loading: false });
  }, [cancelIfOwner, clearKeepAlive, clearWatchdog]);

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
      if (watchdogRef.current !== null) {
        window.clearTimeout(watchdogRef.current);
        watchdogRef.current = null;
      }
      if (keepAliveRef.current !== null) {
        window.clearInterval(keepAliveRef.current);
        keepAliveRef.current = null;
      }
      const owned = ownedTokenRef.current;
      if (owned !== 0 && owned === activeSpeakToken) {
        activeSpeakToken += 1;
        ownedTokenRef.current = 0;
        synth.cancel();
      }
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
      clearWatchdog();
      clearKeepAlive();
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      const token = activeSpeakToken + 1;
      activeSpeakToken = token;
      ownedTokenRef.current = token;
      synth.cancel();
      setState({ speaking: false, loading: true });
      let awaitingStart = true;

      const finishAwaitingStart = () => {
        awaitingStart = false;
        clearWatchdog();
      };

      const utterance = new SpeechSynthesisUtterance(trimmed);
      const voice = selectVoice(synth.getVoices(), professorId);
      const voiceLang = voice?.lang.toLowerCase().replace('_', '-') ?? '';
      if (voice && voiceLang.startsWith(PREFERRED_LANG)) {
        try {
          utterance.voice = voice;
          utterance.lang = voice.lang;
        } catch (error) {
          console.warn('[useTTS] Selected voice could not be applied:', error);
          utterance.lang = 'de-DE';
        }
      } else {
        if (voice) {
          try {
            utterance.voice = voice;
          } catch (error) {
            console.warn('[useTTS] Selected voice could not be applied:', error);
          }
        }
        utterance.lang = 'de-DE';
      }
      utterance.rate = SPEECH_RATE;
      utterance.pitch = 1;
      utterance.volume = 1;

      const startKeepAlive = () => {
        if (keepAliveRef.current !== null) return;
        keepAliveRef.current = window.setInterval(() => {
          if (requestId !== requestIdRef.current || token !== activeSpeakToken) return;
          if (!window.speechSynthesis.speaking) return;
          // Chrome stops long utterances after about 15s unless playback is nudged.
          window.speechSynthesis.pause();
          window.speechSynthesis.resume();
        }, CHROME_KEEPALIVE_MS);
      };

      utterance.onstart = () => {
        if (requestId !== requestIdRef.current) return;
        finishAwaitingStart();
        if (token !== activeSpeakToken) {
          clearKeepAlive();
          setState({ speaking: false, loading: false });
          return;
        }
        setState({ speaking: true, loading: false });
        startKeepAlive();
      };

      const releaseOwnership = () => {
        if (ownedTokenRef.current === token) ownedTokenRef.current = 0;
      };

      utterance.onend = () => {
        if (requestId !== requestIdRef.current) return;
        finishAwaitingStart();
        clearKeepAlive();
        releaseOwnership();
        setState({ speaking: false, loading: false });
      };

      utterance.onerror = (event) => {
        if (requestId !== requestIdRef.current) return;
        finishAwaitingStart();
        clearKeepAlive();
        releaseOwnership();
        setState({ speaking: false, loading: false });
        if (event.error !== 'canceled' && event.error !== 'interrupted') {
          console.warn('[useTTS] speechSynthesis error:', event.error);
        }
      };

      // cancel() and speak() in the same turn are dropped by Chrome.
      window.setTimeout(() => {
        if (requestId !== requestIdRef.current) return;
        if (token !== activeSpeakToken) {
          finishAwaitingStart();
          setState({ speaking: false, loading: false });
          return;
        }
        try {
          synth.speak(utterance);
        } catch (error) {
          if (requestId !== requestIdRef.current) return;
          finishAwaitingStart();
          clearKeepAlive();
          releaseOwnership();
          setState({ speaking: false, loading: false });
          console.warn('[useTTS] Failed to start speechSynthesis:', error);
          return;
        }

        // Fires only while this utterance is still waiting for onstart.
        // onend/onerror clear it. A newer speak() from any button takes the token,
        // so this timer cannot mark a finished button as speaking.
        watchdogRef.current = window.setTimeout(() => {
          watchdogRef.current = null;
          if (!awaitingStart || requestId !== requestIdRef.current) return;
          finishAwaitingStart();
          if (token !== activeSpeakToken || ownedTokenRef.current !== token) {
            setState({ speaking: false, loading: false });
            return;
          }
          if (synth.speaking || synth.pending) {
            setState({ speaking: true, loading: false });
            startKeepAlive();
            return;
          }
          console.warn('[useTTS] speechSynthesis did not start.');
          setState({ speaking: false, loading: false });
        }, START_WATCHDOG_MS);
      }, 0);

      return Promise.resolve();
    },
    [clearKeepAlive, clearWatchdog, professorId],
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
