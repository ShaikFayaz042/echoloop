import { useEffect, useRef, useState, useCallback } from 'react';
import { useWebSocket } from '../hooks/useWebSocket';
import { useAudioPlayback } from '../hooks/useAudioPlayback';

// Custom Scrollbar Styling for Glassmorphism
const ScrollbarStyles = () => (
  <style>
    {`
      .glass-scroll::-webkit-scrollbar { width: 6px; }
      .glass-scroll::-webkit-scrollbar-track { background: transparent; }
      .glass-scroll::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.2); border-radius: 10px; }
      .glass-scroll::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.3); }
    `}
  </style>
);

const getSpeechRecognition = () => {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
};

// Cleaned up utterance validator
const isValidUtterance = (text) => {
  let cleanText = text.toLowerCase().replace(/[.,!?]/g, '').trim();
  if (!cleanText) return false;

  const fillers = ['um', 'umm', 'uh', 'uhh', 'ah', 'ahh', 'like', 'so', 'aaa'];
  const words = cleanText.split(' ');
  const isOnlyFillers = words.every(word => fillers.includes(word));
  
  if (isOnlyFillers || cleanText.length < 1) {
    return false;
  }
  return true;
};

export default function AudioInterface() {
  const [isConnected, setIsConnected] = useState(false);
  const [agentState, setAgentState] = useState('disconnected');
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [messages, setMessages] = useState([]);
  const [statusText, setStatusText] = useState('Ready');
  const [liveTranscript, setLiveTranscript] = useState('');

  const recognitionRef = useRef(null);
  const isConnectedRef = useRef(false);
  const chatEndRef = useRef(null);
  
  // Timers & Metrics
  const turnPauseTimerRef = useRef(null);
  const fallbackUnlockTimerRef = useRef(null);
  const idleTimerRef = useRef(null);
  const turnMetricsRef = useRef({ tSpeechEnd: 0, tSent: 0 });
  
  // State Refs for synchronous callbacks
  const aiMessageTextRef = useRef(''); 
  const isFirstChunkRef = useRef(true);
  const isAiSpeakingRef = useRef(false);
  const isProcessingTurnRef = useRef(false); 
  
  // Buffer for seamless text across browser cut-offs
  const accumulatedTranscriptRef = useRef('');

  const { playPCMChunk, stopPlayback, initAudioContext, getAudioClock } = useAudioPlayback();

  const clearTimers = useCallback(() => {
    if (turnPauseTimerRef.current) clearTimeout(turnPauseTimerRef.current);
    if (fallbackUnlockTimerRef.current) clearTimeout(fallbackUnlockTimerRef.current);
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
  }, []);

  const handleTextChunk = useCallback((chunkText) => {
    aiMessageTextRef.current += chunkText;
    setMessages((prev) => {
      const newMessages = [...prev];
      if (newMessages.length > 0 && newMessages[newMessages.length - 1].sender === 'AI') {
        newMessages[newMessages.length - 1].text = aiMessageTextRef.current;
      }
      return newMessages;
    });
  }, []);

  const handleAudioChunk = useCallback((chunk) => {
    if (isFirstChunkRef.current) {
      console.log(`[Telemetry] [Frontend] First audio chunk received!`);
      isFirstChunkRef.current = false;
    }

    if (fallbackUnlockTimerRef.current) clearTimeout(fallbackUnlockTimerRef.current);

    isAiSpeakingRef.current = true;
    
    // Shut off mic while AI speaks to prevent echo
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch (err) {}
    }

    setAgentState('speaking');
    setUserSpeaking(false);
    setStatusText('Assistant speaking');

    playPCMChunk(chunk);

    const { currentTime, expectedEndTime } = getAudioClock();
    const timeUntilEndMs = Math.max(0, (expectedEndTime - currentTime) * 1000);

    if (turnPauseTimerRef.current) clearTimeout(turnPauseTimerRef.current);
    
    turnPauseTimerRef.current = window.setTimeout(() => {
      isAiSpeakingRef.current = false;
      isFirstChunkRef.current = true;
      isProcessingTurnRef.current = false; 
      
      if (isConnectedRef.current) {
        setAgentState('listening');
        setStatusText('Listening');
        setUserSpeaking(false);
        try { recognitionRef.current?.start(); } catch (err) {}
      }
    }, timeUntilEndMs + 300); 
  }, [playPCMChunk, getAudioClock]);

  const { sendTextMessage, sendAbortSignal } = useWebSocket('ws://localhost:5000', handleAudioChunk, handleTextChunk);

  const sendToBackend = useCallback((text) => {
    const textToSend = text.trim();
    if (!textToSend || isProcessingTurnRef.current) return; 
    
    console.log(`\n🚀 [Client] TRIGGERING BACKEND API CALL WITH TEXT: "${textToSend}"`);

    isProcessingTurnRef.current = true; 

    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch (err) {}
    }
    clearTimers();

    turnMetricsRef.current.tSent = performance.now();
    initAudioContext(); 
    
    setMessages((prev) => [...prev, { id: `${Date.now()}-user`, sender: 'User', text: textToSend }]);
    setLiveTranscript(''); 
    accumulatedTranscriptRef.current = ''; 
    
    setUserSpeaking(false);
    setAgentState('thinking');
    setStatusText('Thinking');
    
    aiMessageTextRef.current = ''; 
    const aiMessageId = `${Date.now()}-ai`;
    setMessages((prev) => [...prev, { id: aiMessageId, sender: 'AI', text: '' }]); 
    
    sendTextMessage(textToSend);

    fallbackUnlockTimerRef.current = window.setTimeout(() => {
      if (isProcessingTurnRef.current && isConnectedRef.current) {
        console.warn(`[client] Safety fallback: Unlocking microphone.`);
        isProcessingTurnRef.current = false;
        setAgentState('listening');
        setStatusText('Listening');
        try { recognitionRef.current?.start(); } catch (err) {}
      }
    }, 15000);

  }, [initAudioContext, sendTextMessage, clearTimers]);

  // OPTIMIZATION: Instant Force Submit Function
  const forceSubmit = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    
    // Grab whatever text is currently accumulated + live transcript
    const textToSubmit = (accumulatedTranscriptRef.current).trim();
    
    if (textToSubmit && isValidUtterance(textToSubmit) && !isProcessingTurnRef.current) {
      console.log('[client] ⚡ INSTANT SUBMIT TRIGGERED VIA HOTKEY');
      sendToBackend(textToSubmit);
    }
  }, [sendToBackend]);

  // Hook up the Spacebar to trigger instant submission
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code === 'Space' && agentState === 'listening' && !isProcessingTurnRef.current) {
        e.preventDefault(); // Prevents page from scrolling down
        forceSubmit();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [agentState, forceSubmit]);

  const startRecognition = useCallback(() => {
    const RecognitionCtor = getSpeechRecognition();
    if (!RecognitionCtor) {
      setStatusText('Speech recognition unsupported in this browser');
      return;
    }

    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch (err) {}
    }

    const recognition = new RecognitionCtor();
    recognition.lang = 'en-US';
    recognition.continuous = true;
    recognition.interimResults = true; 
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setStatusText('Listening');
      setAgentState('listening');
      setUserSpeaking(true);
    };

    recognition.onresult = (event) => {
      if (isAiSpeakingRef.current || isProcessingTurnRef.current) return; 

      let interim = '';
      let final = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          final += event.results[i][0].transcript + ' ';
        } else {
          interim += event.results[i][0].transcript + ' ';
        }
      }

      if (final) {
        accumulatedTranscriptRef.current += final;
      }

      const displayText = (accumulatedTranscriptRef.current + interim).trim();
      if (displayText) {
        setLiveTranscript(displayText);
        setUserSpeaking(true);
      }

      // FIX: Set timer back to 3.5 seconds so long answers aren't interrupted
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        const textToSubmit = accumulatedTranscriptRef.current.trim();
        if (textToSubmit && isValidUtterance(textToSubmit) && !isProcessingTurnRef.current) {
          console.log('[client] Silence limit (3.5s) reached. Submitting answer.');
          sendToBackend(textToSubmit);
        } else {
          accumulatedTranscriptRef.current = '';
          setLiveTranscript('');
        }
      }, 4000); // 3.5s ensures you don't get cut off while thinking
    };

    recognition.onerror = () => {}; 

    recognition.onend = () => {
      if (isConnectedRef.current && !isAiSpeakingRef.current && !isProcessingTurnRef.current) {
        try { recognition.start(); } catch (err) {}
      }
    };

    recognitionRef.current = recognition;
    try { recognition.start(); } catch (err) {}
  }, [sendToBackend]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveTranscript]);

  useEffect(() => {
    isConnectedRef.current = isConnected;
    if (!isConnected) {
      clearTimers();
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch (err) {}
      }
      stopPlayback(); 
    }
  }, [isConnected, stopPlayback, clearTimers]);

  useEffect(() => {
    return () => {
      clearTimers();
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch (err) {}
      }
      stopPlayback();
    };
  }, [stopPlayback, clearTimers]);

  const toggleConnection = () => {
    if (isConnected) {
      clearTimers();
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch (err) {}
      }
      setIsConnected(false);
      isProcessingTurnRef.current = false; 
      setMessages([]);
      setLiveTranscript('');
      accumulatedTranscriptRef.current = '';
      setUserSpeaking(false);
      setAgentState('disconnected');
      setStatusText('Ready');
      sendAbortSignal(); 
      return;
    }

    setIsConnected(true);
    setAgentState('speaking');
    setUserSpeaking(false);
    initAudioContext();
    
    setMessages([{ id: 'welcome', sender: 'AI', text: 'Hello! I am your AI interviewer. Shall we begin?' }]);
    
    setTimeout(() => {
      setAgentState('listening');
      setStatusText('Listening');
      startRecognition(); 
    }, 1000);
  };

  return (
    <div className="min-h-screen bg-linear-to-br from-slate-950 via-gray-900 to-black text-gray-100 flex items-center justify-center p-6 font-sans">
      <ScrollbarStyles />

      <div className="flex w-full max-w-6xl h-[85vh] bg-white/5 backdrop-blur-2xl border border-white/10 rounded-3xl shadow-[0_8px_32px_rgba(0,0,0,0.5)] overflow-hidden">
        <div className="flex-1 flex flex-col relative p-10">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-extrabold tracking-wide bg-clip-text text-transparent bg-linear-to-r from-cyan-400 to-blue-500">
              MockMate Voice
            </h2>
            <p className="text-gray-400 mt-2 text-sm tracking-widest uppercase">AI Interview Agent</p>
          </div>

          <div className="flex justify-center items-center gap-16 mt-8 flex-1">
            <div className="flex flex-col items-center">
              <div
                className={`w-40 h-40 rounded-full flex items-center justify-center text-3xl font-bold tracking-widest transition-all duration-500 ${!isConnected ? 'bg-gray-800/30 border border-gray-600/30 text-gray-600' : agentState === 'speaking' ? 'bg-cyan-500/30 border-2 border-cyan-400/80 shadow-[0_0_60px_rgba(34,211,238,0.6)] animate-pulse text-cyan-100 scale-105' : agentState === 'thinking' ? 'bg-cyan-500/10 border border-cyan-500/40 shadow-[0_0_20px_rgba(34,211,238,0.2)] animate-pulse text-cyan-300' : 'bg-white/5 border border-white/10 shadow-lg text-gray-400 scale-100'}`}
              >
                AI
              </div>
              <p className="mt-6 font-mono text-sm tracking-widest text-cyan-400/70 uppercase">
                {!isConnected ? 'Offline' : agentState === 'speaking' ? 'Speaking...' : agentState === 'thinking' ? 'Thinking...' : 'Listening...'}
              </p>
            </div>

            <div className="flex flex-col items-center">
              <div
                className={`w-40 h-40 rounded-full flex items-center justify-center text-3xl font-bold tracking-widest transition-all duration-500 ${!isConnected ? 'bg-gray-800/30 border border-gray-600/30 text-gray-600' : userSpeaking ? 'bg-amber-500/30 border-2 border-amber-400/80 shadow-[0_0_60px_rgba(251,191,36,0.6)] animate-pulse text-amber-100 scale-105' : 'bg-white/5 border border-white/10 shadow-lg text-gray-400 scale-100'}`}
              >
                YOU
              </div>
              <p className="mt-6 font-mono text-sm tracking-widest text-amber-400/70 uppercase">
                {!isConnected ? 'Offline' : userSpeaking ? 'Speaking...' : 'Listening...'}
              </p>
            </div>
          </div>

          <div className="text-center mt-12 mb-6">
            <button
              onClick={toggleConnection}
              className={`px-10 py-4 rounded-full font-bold tracking-wide transition-all duration-300 shadow-xl backdrop-blur-md border ${isConnected ? 'bg-red-500/20 border-red-500/50 text-red-300 hover:bg-red-500/30 hover:shadow-[0_0_20px_rgba(239,68,68,0.4)]' : 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/30 hover:shadow-[0_0_20px_rgba(16,185,129,0.4)]'}`}
            >
              {isConnected ? 'End Interview' : 'Start Interview'}
            </button>
          </div>

          <div className="mt-auto font-mono text-xs text-gray-500 flex justify-between items-center px-4 uppercase">
            <p>Connection: {isConnected ? <span className="text-emerald-400 font-bold">Live</span> : <span className="text-red-400">Offline</span>}</p>
            <p>Engine: {statusText}</p>
            {/* Display shortcut helper when listening */}
            {agentState === 'listening' ? (
               <p className="text-amber-400 font-bold animate-pulse">Press SPACE to Send</p>
            ) : (
               <p>Mic: {isConnected ? 'Active' : 'Off'}</p>
            )}
          </div>
        </div>

        <div className="w-112.5 bg-black/40 border-l border-white/10 p-6 flex flex-col relative z-10 shadow-inner">
          <h3 className="text-sm font-bold tracking-widest text-gray-400 uppercase mb-6 pb-4 border-b border-white/10">
            Interview Transcript
          </h3>

          <div className="glass-scroll flex-1 overflow-y-auto pr-4 flex flex-col gap-6">
            {liveTranscript ? (
              <div className="rounded-2xl border border-amber-500/20 bg-amber-900/20 p-4 text-sm text-amber-50 transition-all">
                {liveTranscript}
              </div>
            ) : null}
            {messages.length === 0 ? (
              <div className="flex h-full items-center justify-center text-gray-600 font-mono text-sm uppercase text-center px-4">
                {isConnected ? 'Listening for your response...' : 'Connect to start interview'}
              </div>
            ) : (
              messages.map((msg, idx) => {
                const isAI = msg.sender === 'AI';
                return (
                  <div key={idx} className={`flex flex-col max-w-[85%] ${isAI ? 'self-start' : 'self-end'}`}>
                    <span className={`text-xs mb-1 font-mono tracking-wider pl-1 ${isAI ? 'text-cyan-400' : 'text-amber-400'}`}>
                      {msg.sender}
                    </span>
                    <div className={`p-4 rounded-2xl backdrop-blur-md border shadow-lg text-sm leading-relaxed ${isAI ? 'bg-cyan-900/30 border-cyan-500/20 text-cyan-50 rounded-tl-none' : 'bg-amber-900/30 border-amber-500/20 text-amber-50 rounded-tr-none'}`}>
                      {msg.text}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>
        </div>
      </div>
    </div>
  );
}