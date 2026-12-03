import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, X, Volume2, ArrowRight, Keyboard } from 'lucide-react';

export type VoiceHeroServiceMode =
  | 'all'
  | 'packages'
  | 'tickets'
  | 'hotels'
  | 'transfers'
  | 'flights';

export interface VoiceCommandCompletion {
  transcript: string;
  detectedMode: VoiceHeroServiceMode;
  detectedDuration?: string;
  detectedPax?: number;
}

interface VoiceCommandModalProps {
  isOpen: boolean;
  currentMode: VoiceHeroServiceMode;
  onClose: () => void;
  onComplete: (payload: VoiceCommandCompletion) => void;
}

const SPOKEN_NUMS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10
};

export function parseVoiceCommandIntent(
  rawText: string,
  fallbackMode: VoiceHeroServiceMode
): VoiceCommandCompletion {
  const transcript = rawText.trim();
  const q = transcript.toLowerCase();

  // Detect spoken traveller count
  let detectedPax: number | undefined;
  const paxNum = q.match(/(\d{1,2})\s*(?:people|persons|pax|travellers|travelers|adults|guests)/i);
  if (paxNum) {
    const n = parseInt(paxNum[1], 10);
    if (n >= 1 && n <= 10) detectedPax = n;
  } else {
    for (const [w, val] of Object.entries(SPOKEN_NUMS)) {
      if (new RegExp(`\\b${w}\\s+(?:people|persons|pax|travellers|travelers|adults|guests)\\b`, 'i').test(q)) {
        detectedPax = val;
        break;
      }
    }
    if (!detectedPax && /\bcouple\b|\bhoneymoon\b/i.test(q)) detectedPax = 2;
    if (!detectedPax && /\bfamily\b/i.test(q)) detectedPax = 4;
  }

  // Detect spoken duration bucket
  let detectedDuration: string | undefined;
  const daysMatch = q.match(/(\d{1,2})\s*(?:days?|nights?)/i);
  let daysVal: number | undefined;
  if (daysMatch) {
    daysVal = parseInt(daysMatch[1], 10);
  } else {
    for (const [w, val] of Object.entries(SPOKEN_NUMS)) {
      if (new RegExp(`\\b${w}\\s+(?:days?|nights?)\\b`, 'i').test(q)) {
        daysVal = val;
        break;
      }
    }
  }
  if (daysVal !== undefined) {
    if (daysVal <= 3) detectedDuration = '1-3';
    else if (daysVal <= 5) detectedDuration = '4-5';
    else detectedDuration = '6+';
  } else if (/\bweekend\b/i.test(q)) {
    detectedDuration = '1-3';
  } else if (/\bweek\b/i.test(q)) {
    detectedDuration = '6+';
  }

  // Detect service category intent
  const asksBuildCustom = /\b(build|create|make me|plan|custom|itinerary|with hotel|and transfer|and tickets)\b/i.test(q);
  const asksTicket = /\b(ticket|tickets|pass|passes|entry|admission|skycab|merdeka|madeka|petronas|sunway lagoon|legoland|aquaria|kl tower|theme park)\b/i.test(q);
  const asksHotel = /\b(hotel|hotels|resort|resorts|room|rooms|stay|stays|villa)\b/i.test(q);
  const asksTransfer = /\b(transfer|transfers|cab|taxi|pickup|drop|chauffeur|mpv|van|airport ride|driver)\b/i.test(q);
  const asksFlight = /\b(flight|flights|airline|airfare|fly|flying|seat|kul to|klia to langkawi)\b/i.test(q);
  const asksPackage = /\b(package|packages|tour|tours|holiday|holidays|vacation|getaway)\b/i.test(q);

  let detectedMode: VoiceHeroServiceMode = fallbackMode;
  if (asksBuildCustom && (asksHotel || asksTicket || asksTransfer || asksPackage)) {
    detectedMode = 'all';
  } else if (asksFlight && !asksHotel && !asksPackage) {
    detectedMode = 'flights';
  } else if (asksTransfer && !asksHotel && !asksPackage && !asksTicket) {
    detectedMode = 'transfers';
  } else if (asksHotel && !asksPackage && !asksTicket) {
    detectedMode = 'hotels';
  } else if (asksTicket && !asksPackage && !asksHotel) {
    detectedMode = 'tickets';
  } else if (asksPackage) {
    detectedMode = 'packages';
  }

  return {
    transcript,
    detectedMode,
    detectedDuration,
    detectedPax
  };
}

// ---------------------------------------------------------------------------
// Synchronous User-Gesture Web Speech Controller
// iOS Safari & Android Chrome require SpeechRecognition.start() to execute
// synchronously inside the tap/click handler stack rather than inside useEffect.
// ---------------------------------------------------------------------------
export interface VoiceSessionSnapshot {
  isListening: boolean;
  isSupported: boolean;
  transcript: string;
  interimTranscript: string;
  statusMessage: string;
  errorCode: string | null;
  finalizedText: string | null;
}

const DEFAULT_STATUS = 'Listening... Speak your trip, ticket, hotel or transfer';

let activeRecognition: any = null;
let sessionTranscript = '';
let sessionState: VoiceSessionSnapshot = {
  isListening: false,
  isSupported: true,
  transcript: '',
  interimTranscript: '',
  statusMessage: DEFAULT_STATUS,
  errorCode: null,
  finalizedText: null
};

const sessionListeners = new Set<(snap: VoiceSessionSnapshot) => void>();

function notifyListeners() {
  const snap = { ...sessionState };
  sessionListeners.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      // Ignore subscriber errors
    }
  });
}

function updateSession(patch: Partial<VoiceSessionSnapshot>) {
  sessionState = { ...sessionState, ...patch };
  notifyListeners();
}

export function getVoiceSessionSnapshot(): VoiceSessionSnapshot {
  return { ...sessionState };
}

export function subscribeVoiceSession(cb: (snap: VoiceSessionSnapshot) => void): () => void {
  sessionListeners.add(cb);
  cb({ ...sessionState });
  return () => {
    sessionListeners.delete(cb);
  };
}

export function abortSyncVoiceCapture() {
  if (activeRecognition) {
    try {
      activeRecognition.onstart = null;
      activeRecognition.onresult = null;
      activeRecognition.onerror = null;
      activeRecognition.onend = null;
      activeRecognition.abort();
    } catch {
      // Ignore abort errors
    }
    activeRecognition = null;
  }
  sessionTranscript = '';
  updateSession({
    isListening: false,
    transcript: '',
    interimTranscript: '',
    finalizedText: null,
    errorCode: null,
    statusMessage: DEFAULT_STATUS
  });
}

export function stopSyncVoiceCapture() {
  if (activeRecognition) {
    try {
      activeRecognition.stop();
    } catch {
      // Ignore stop errors
    }
  }
}

export function startSyncVoiceCapture(): boolean {
  if (typeof window === 'undefined') return false;

  const SpeechRec =
    (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

  if (!SpeechRec) {
    activeRecognition = null;
    sessionTranscript = '';
    updateSession({
      isListening: false,
      isSupported: false,
      transcript: '',
      interimTranscript: '',
      finalizedText: null,
      errorCode: 'unsupported',
      statusMessage:
        'Live browser mic is unavailable here. Tap the box below to dictate with your keyboard mic (🎙️) or type.'
    });
    return false;
  }

  if (activeRecognition) {
    try {
      activeRecognition.onstart = null;
      activeRecognition.onresult = null;
      activeRecognition.onerror = null;
      activeRecognition.onend = null;
      activeRecognition.abort();
    } catch {
      // Ignore cleanup errors
    }
    activeRecognition = null;
  }

  sessionTranscript = '';
  updateSession({
    isListening: false,
    isSupported: true,
    transcript: '',
    interimTranscript: '',
    finalizedText: null,
    errorCode: null,
    statusMessage: 'Starting microphone... Speak clearly now'
  });

  try {
    const recognition = new SpeechRec();
    const browserLang =
      typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';
    recognition.lang = browserLang || 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      updateSession({
        isListening: true,
        isSupported: true,
        errorCode: null,
        statusMessage: 'Listening... Tell me what you want to book or build'
      });
    };

    recognition.onresult = (event: any) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const txt = res?.[0]?.transcript || '';
        if (res.isFinal) finalChunk += ` ${txt}`;
        else interimChunk += ` ${txt}`;
      }
      if (finalChunk.trim()) {
        sessionTranscript = `${sessionTranscript} ${finalChunk}`.trim();
      }
      updateSession({
        transcript: sessionTranscript,
        interimTranscript: interimChunk.trim()
      });
    };

    recognition.onerror = (event: any) => {
      const errCode = String(event?.error || 'unknown');
      if (errCode === 'aborted') {
        updateSession({ isListening: false });
        return;
      }

      if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
        updateSession({
          isListening: false,
          errorCode: errCode,
          statusMessage:
            'Microphone access was blocked or unavailable. Use the dictation box below (keyboard 🎙️) or allow mic access in browser settings.'
        });
      } else if (errCode === 'no-speech') {
        updateSession({
          isListening: false,
          errorCode: errCode,
          statusMessage: 'No speech detected yet. Tap the microphone above to try again, or dictate below.'
        });
      } else if (errCode === 'network') {
        updateSession({
          isListening: false,
          errorCode: errCode,
          statusMessage:
            'Browser speech service is offline. Use the keyboard dictation box below or pick a quick trip prompt.'
        });
      } else {
        updateSession({
          isListening: false,
          errorCode: errCode,
          statusMessage:
            'Could not capture voice clearly. Tap the microphone again or use the dictation box below.'
        });
      }
    };

    recognition.onend = () => {
      const captured = sessionTranscript.trim();
      activeRecognition = null;
      updateSession({
        isListening: false,
        finalizedText: captured || null
      });
    };

    activeRecognition = recognition;
    // Synchronous start inside user gesture stack (required for iOS Safari / Android Chrome)
    recognition.start();
    updateSession({ isListening: true });
    return true;
  } catch (err: any) {
    activeRecognition = null;
    const msg = String(err?.message || '').toLowerCase();
    const blocked = msg.includes('not-allowed') || msg.includes('permission');
    updateSession({
      isListening: false,
      isSupported: !blocked ? sessionState.isSupported : false,
      errorCode: blocked ? 'not-allowed' : 'start-failed',
      statusMessage: blocked
        ? 'Microphone permission blocked by browser. Use your keyboard 🎙️ mic below or type your request.'
        : 'Tap the microphone button above to start speaking, or dictate below.'
    });
    return false;
  }
}

const VOICE_EXAMPLES = [
  'Merdeka 118 ticket',
  'Build a 4 days Langkawi family package',
  'KLIA to Kuala Lumpur private MPV transfer',
  '5 star hotel in Kuala Lumpur for 3 nights'
];

export default function VoiceCommandModal({
  isOpen,
  currentMode,
  onClose,
  onComplete
}: VoiceCommandModalProps) {
  const [snap, setSnap] = useState<VoiceSessionSnapshot>(getVoiceSessionSnapshot);
  const [manualText, setManualText] = useState('');
  const [showKeyboardFallback, setShowKeyboardFallback] = useState(false);

  const completedRef = useRef(false);
  const manualInputRef = useRef<HTMLInputElement | null>(null);

  const finalizeAndSubmit = (spoken: string) => {
    const clean = spoken.trim();
    if (!clean || completedRef.current) return;
    completedRef.current = true;
    abortSyncVoiceCapture();
    onComplete(parseVoiceCommandIntent(clean, currentMode));
  };

  useEffect(() => {
    const unsub = subscribeVoiceSession((next) => {
      setSnap(next);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (isOpen) {
      completedRef.current = false;
      setManualText('');
      const current = getVoiceSessionSnapshot();
      setSnap(current);
      setShowKeyboardFallback(
        !current.isSupported ||
          current.errorCode === 'not-allowed' ||
          current.errorCode === 'service-not-allowed' ||
          current.errorCode === 'network' ||
          current.errorCode === 'unsupported'
      );
    } else {
      abortSyncVoiceCapture();
      setShowKeyboardFallback(false);
    }
  }, [isOpen]);

  // Auto-open dictation box whenever browser speech API reports unsupported/blocked
  useEffect(() => {
    if (!isOpen) return;
    if (
      !snap.isSupported ||
      snap.errorCode === 'not-allowed' ||
      snap.errorCode === 'service-not-allowed' ||
      snap.errorCode === 'network' ||
      snap.errorCode === 'unsupported'
    ) {
      setShowKeyboardFallback(true);
    }
  }, [isOpen, snap.isSupported, snap.errorCode]);

  // Submit automatically when Web Speech API finishes with recognized speech
  useEffect(() => {
    if (isOpen && snap.finalizedText && !completedRef.current) {
      finalizeAndSubmit(snap.finalizedText);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, snap.finalizedText]);

  if (!isOpen) return null;

  const combinedText = [snap.transcript, snap.interimTranscript].filter(Boolean).join(' ').trim();

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#0D1B3E]/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-2.5 sm:p-4"
      onClick={() => {
        abortSyncVoiceCapture();
        onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white rounded-[26px] sm:rounded-[28px] shadow-2xl border border-slate-200 overflow-hidden max-h-[85dvh] overflow-y-auto pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        {/* Top bar */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#0D1B3E] to-[#12306B] text-white flex items-center justify-between gap-3 sticky top-0 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#0066FF] flex items-center justify-center shrink-0">
              <Volume2 className="w-4 h-4 text-white" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-blue-200">
                GFK Voice Trip Command
              </div>
              <div className="text-sm font-extrabold truncate">
                Speak to Search or Build Your Trip
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              abortSyncVoiceCapture();
              onClose();
            }}
            aria-label="Close voice command"
            className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Center Live Microphone Visualizer */}
        <div className="p-5 sm:p-6 flex flex-col items-center text-center space-y-4">
          <button
            type="button"
            onClick={() => {
              if (snap.isListening) {
                if (combinedText) finalizeAndSubmit(combinedText);
                else stopSyncVoiceCapture();
              } else {
                const ok = startSyncVoiceCapture();
                if (!ok) {
                  setShowKeyboardFallback(true);
                  setTimeout(() => manualInputRef.current?.focus(), 60);
                }
              }
            }}
            className="relative flex items-center justify-center cursor-pointer focus:outline-none min-h-[72px] min-w-[72px]"
            aria-label={snap.isListening ? 'Stop listening' : 'Start listening'}
          >
            {snap.isListening && (
              <>
                <span className="absolute w-24 h-24 rounded-full bg-[#0066FF]/20 animate-ping" />
                <span className="absolute w-20 h-20 rounded-full bg-[#0066FF]/15 animate-pulse" />
              </>
            )}
            <span
              className={`relative z-10 w-16 h-16 rounded-full flex items-center justify-center shadow-lg transition-all ${
                snap.isListening
                  ? 'bg-[#0066FF] text-white scale-105'
                  : snap.isSupported
                  ? 'bg-[#0D1B3E] hover:bg-[#0066FF] text-white'
                  : 'bg-slate-200 text-slate-600'
              }`}
            >
              {snap.isListening ? <Mic className="w-7 h-7" /> : <MicOff className="w-7 h-7" />}
            </span>
          </button>

          <div className="space-y-1.5 w-full">
            <p className="text-xs font-bold text-[#0066FF] uppercase tracking-wider">
              {snap.isListening
                ? 'Listening live...'
                : snap.isSupported
                ? 'Tap mic to speak'
                : 'Keyboard dictation ready'}
            </p>
            <div className="min-h-[54px] rounded-2xl bg-[#F8FAFC] border border-slate-200 px-4 py-3 flex items-center justify-center">
              {combinedText ? (
                <p className="text-sm sm:text-base font-extrabold text-[#0D1B3E] break-words">
                  &ldquo;{combinedText}&rdquo;
                </p>
              ) : (
                <p className="text-xs sm:text-sm text-slate-600 font-medium leading-relaxed">
                  {snap.statusMessage}
                </p>
              )}
            </div>
          </div>

          {combinedText && (
            <button
              type="button"
              onClick={() => finalizeAndSubmit(combinedText)}
              className="w-full min-h-[46px] py-3 px-4 rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-md cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>Find &amp; Build This Now</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}

          {/* Universal Cross-Browser Dictation Input (16px font prevents iOS zoom, supports phone keyboard mic everywhere) */}
          {showKeyboardFallback ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (manualText.trim()) finalizeAndSubmit(manualText);
              }}
              className="w-full space-y-2 text-left bg-blue-50/70 border border-blue-200/90 rounded-2xl p-3"
            >
              <label
                htmlFor="gfk-voice-dictate-input"
                className="flex items-center gap-1.5 text-[11px] font-bold text-[#0D1B3E]"
              >
                <Keyboard className="w-3.5 h-3.5 text-[#0066FF] shrink-0" />
                <span>Speak using your phone keyboard mic (🎙️) or type your trip</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="gfk-voice-dictate-input"
                  ref={manualInputRef}
                  type="text"
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder="e.g. 4 days Langkawi family trip"
                  className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-base font-semibold text-[#0D1B3E] placeholder:text-slate-400 outline-none focus:border-[#0066FF]"
                />
                <button
                  type="submit"
                  disabled={!manualText.trim()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] disabled:opacity-50 text-white text-xs font-extrabold whitespace-nowrap cursor-pointer"
                >
                  Build
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setShowKeyboardFallback(true);
                setTimeout(() => manualInputRef.current?.focus(), 60);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-[#0066FF] py-1.5 px-3 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>Or use keyboard mic / type</span>
            </button>
          )}

          {/* Quick spoken examples */}
          <div className="w-full pt-2 border-t border-slate-100 space-y-2 text-left">
            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Try saying (or tap to run):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {VOICE_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => finalizeAndSubmit(example)}
                  className="min-h-[36px] px-3 py-1.5 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-[#0066FF] border border-slate-200/80 text-[11.5px] font-semibold text-slate-700 transition-colors cursor-pointer"
                >
                  &ldquo;{example}&rdquo;
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
