import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, X, Volume2, ArrowRight } from 'lucide-react';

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
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [statusMessage, setStatusMessage] = useState('Listening... Speak your trip, ticket, hotel or transfer');
  const [isSupported, setIsSupported] = useState(true);

  const recognitionRef = useRef<any>(null);
  const finalTranscriptRef = useRef('');
  const completedRef = useRef(false);

  const finalizeAndSubmit = (spoken: string) => {
    const clean = spoken.trim();
    if (!clean || completedRef.current) return;
    completedRef.current = true;
    try {
      recognitionRef.current?.stop();
    } catch (_e) {}
    onComplete(parseVoiceCommandIntent(clean, currentMode));
  };

  const startRecognition = () => {
    if (typeof window === 'undefined') return;
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRec) {
      setIsSupported(false);
      setIsListening(false);
      setStatusMessage('Voice recognition is not supported in this browser. Tap a quick voice command below or type in the search bar.');
      return;
    }

    try {
      recognitionRef.current?.abort();
    } catch (_e) {}

    completedRef.current = false;
    finalTranscriptRef.current = '';
    setTranscript('');
    setInterimTranscript('');
    setStatusMessage('Listening... Speak clearly now');

    const recognition = new SpeechRec();
    recognition.lang = 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsListening(true);
      setStatusMessage('Listening... Tell me what you want to book or build');
    };

    recognition.onresult = (event: any) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const txt = res?.[0]?.transcript || '';
        if (res.isFinal) finalChunk += txt;
        else interimChunk += txt;
      }
      if (finalChunk) {
        finalTranscriptRef.current = `${finalTranscriptRef.current} ${finalChunk}`.trim();
        setTranscript(finalTranscriptRef.current);
      }
      setInterimTranscript(interimChunk.trim());
    };

    recognition.onerror = (event: any) => {
      setIsListening(false);
      const errCode = event?.error || '';
      if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
        setStatusMessage('Microphone permission was blocked. Please allow microphone access or tap an example below.');
      } else if (errCode === 'no-speech') {
        setStatusMessage('No speech heard yet. Tap the microphone to try again.');
      } else if (errCode !== 'aborted') {
        setStatusMessage('Could not capture voice clearly. Tap the microphone to speak again.');
      }
    };

    recognition.onend = () => {
      setIsListening(false);
      const captured = finalTranscriptRef.current.trim();
      if (captured && !completedRef.current) {
        finalizeAndSubmit(captured);
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (_e) {
      setIsListening(false);
      setStatusMessage('Tap the microphone button below to start speaking.');
    }
  };

  useEffect(() => {
    if (isOpen) {
      setIsSupported(true);
      startRecognition();
    } else {
      try {
        recognitionRef.current?.abort();
      } catch (_e) {}
      setIsListening(false);
    }
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch (_e) {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const combinedText = [transcript, interimTranscript].filter(Boolean).join(' ').trim();

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#0D1B3E]/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white rounded-[28px] shadow-2xl border border-slate-200 overflow-hidden"
      >
        {/* Top bar */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#0D1B3E] to-[#12306B] text-white flex items-center justify-between gap-3">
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
            onClick={onClose}
            aria-label="Close voice command"
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Center Live Microphone Visualizer */}
        <div className="p-6 flex flex-col items-center text-center space-y-4">
          <button
            type="button"
            onClick={() => {
              if (isListening) {
                if (combinedText) finalizeAndSubmit(combinedText);
                else {
                  try {
                    recognitionRef.current?.stop();
                  } catch (_e) {}
                }
              } else {
                startRecognition();
              }
            }}
            className="relative flex items-center justify-center cursor-pointer focus:outline-none"
            aria-label={isListening ? 'Stop listening' : 'Start listening'}
          >
            {isListening && (
              <>
                <span className="absolute w-24 h-24 rounded-full bg-[#0066FF]/20 animate-ping" />
                <span className="absolute w-20 h-20 rounded-full bg-[#0066FF]/15 animate-pulse" />
              </>
            )}
            <span
              className={`relative z-10 w-16 h-16 rounded-full flex items-center justify-center shadow-lg transition-all ${
                isListening
                  ? 'bg-[#0066FF] text-white scale-105'
                  : isSupported
                  ? 'bg-[#0D1B3E] hover:bg-[#0066FF] text-white'
                  : 'bg-slate-200 text-slate-500'
              }`}
            >
              {isListening ? <Mic className="w-7 h-7" /> : <MicOff className="w-7 h-7" />}
            </span>
          </button>

          <div className="space-y-1.5 w-full">
            <p className="text-xs font-bold text-[#0066FF] uppercase tracking-wider">
              {isListening ? 'Listening live...' : isSupported ? 'Tap mic to speak' : 'Browser fallback'}
            </p>
            <div className="min-h-[54px] rounded-2xl bg-[#F8FAFC] border border-slate-200 px-4 py-3 flex items-center justify-center">
              {combinedText ? (
                <p className="text-sm sm:text-base font-extrabold text-[#0D1B3E] break-words">
                  &ldquo;{combinedText}&rdquo;
                </p>
              ) : (
                <p className="text-xs sm:text-sm text-slate-500 font-medium">
                  {statusMessage}
                </p>
              )}
            </div>
          </div>

          {combinedText && (
            <button
              type="button"
              onClick={() => finalizeAndSubmit(combinedText)}
              className="w-full py-3 px-4 rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-md cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>Find &amp; Build This Now</span>
              <ArrowRight className="w-4 h-4" />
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
                  className="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-[#0066FF] border border-slate-200/80 text-[11.5px] font-semibold text-slate-700 transition-colors cursor-pointer"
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
