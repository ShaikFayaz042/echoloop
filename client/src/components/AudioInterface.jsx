import { useEffect, useRef, useState, useCallback } from 'react';
import { useWebSocket } from '../hooks/useWebSocket';
import { useAudioPlayback } from '../hooks/useAudioPlayback';
import { useContinuousAudio } from '../hooks/useContinuousAudio'; 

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

const isValidUtterance = (text) => {
  const cleanText = text.toLowerCase().replace(/[.,!?]/g, '').trim();
  const fillers = ['um', 'umm', 'uh', 'uhh', 'ah', 'ahh', 'like', 'so', 'aaa'];
  
  const words = cleanText.split(' ');
  const isOnlyFillers = words.every(word => fillers.includes(word));
  
  if (isOnlyFillers || cleanText.length < 3) {
    return false;
  }
  return true;
};

export default function AudioInterface() {
  const [isConnected, setIsConnected] = useState(false);
  const [agentState, setAgentState] = useState('disconnected');
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [messages, setMessages] = useState([]);
  const [statusText, setStatusText] = useState('Loading Model...');
  const [liveTranscript, setLiveTranscript] = useState('');

  const isConnectedRef = useRef(false);
  const chatEndRef = useRef(null);
  const turnPauseTimerRef = useRef(null);
  const fallbackUnlockTimerRef = useRef(null); 
  const aiMessageTextRef = useRef(''); 
  const turnMetricsRef = useRef({ tSpeechEnd: 0, tSent: 0 });
  const isFirstChunkRef = useRef(true);
  
  const isAiSpeakingRef = useRef(false);
  const isProcessingTurnRef = useRef(false); 

  // Dual-Pipeline Refs
  const workerRef = useRef(null); // Main STT (Whisper)
  const visualRecognitionRef = useRef(null); // UI-Only STT (Browser)
  const visualTextRef = useRef(''); // Helps accumulate visual text if browser STT restarts

  const { playPCMChunk, stopPlayback, initAudioContext, getAudioClock } = useAudioPlayback();

  const clearTurnPauseTimer = useCallback(() => {
    if (turnPauseTimerRef.current) {
      window.clearTimeout(turnPauseTimerRef.current);
      turnPauseTimerRef.current = null;
    }
    if (fallbackUnlockTimerRef.current) {
      window.clearTimeout(fallbackUnlockTimerRef.current);
      fallbackUnlockTimerRef.current = null;
    }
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

  const handleSpeechStart = useCallback(() => {
    setUserSpeaking(true);
    setAgentState('listening');
    setStatusText('Hearing you...');
  }, []);

  // 1. Initialize Whisper (VAD hook handles recording the audio)
  const { micState, startVAD, stopVAD } = useContinuousAudio(workerRef, handleSpeechStart);

  // Wrappers to control both STT pipelines together
  const startListening = useCallback(() => {
    visualTextRef.current = '';
    setLiveTranscript('');
    startVAD(); // Start recording for Whisper
    if (visualRecognitionRef.current) {
      try { visualRecognitionRef.current.start(); } catch (err) {}
    }
  }, [startVAD]);

  const stopListening = useCallback(() => {
    stopVAD(); // Stop recording for Whisper
    if (visualRecognitionRef.current) {
      try { visualRecognitionRef.current.stop(); } catch (err) {}
    }
  }, [stopVAD]);

  const handleAudioChunk = useCallback((chunk) => {
    if (isFirstChunkRef.current) {
      const tFirstAudio = performance.now();
      const roundtripTime = (tFirstAudio - turnMetricsRef.current.tSent).toFixed(2);
      console.log(`[Telemetry] [Frontend] First audio chunk received! Network roundtrip: ${roundtripTime}ms`);
      isFirstChunkRef.current = false;
    }

    if (fallbackUnlockTimerRef.current) {
      window.clearTimeout(fallbackUnlockTimerRef.current);
      fallbackUnlockTimerRef.current = null;
    }

    isAiSpeakingRef.current = true;
    
    // Shut off both mics while AI speaks to prevent feedback
    stopListening();

    setAgentState('speaking');
    setUserSpeaking(false);
    setStatusText('Assistant speaking');

    playPCMChunk(chunk);

    const { currentTime, expectedEndTime } = getAudioClock();
    const timeUntilEndMs = Math.max(0, (expectedEndTime - currentTime) * 1000);

    if (turnPauseTimerRef.current) window.clearTimeout(turnPauseTimerRef.current);
    
    turnPauseTimerRef.current = window.setTimeout(() => {
      isAiSpeakingRef.current = false;
      isFirstChunkRef.current = true;
      isProcessingTurnRef.current = false; 
      
      if (isConnectedRef.current) {
        setAgentState('listening');
        setStatusText('Listening');
        setUserSpeaking(false);
        startListening(); // Re-enable both mics when AI is done
      }
    }, timeUntilEndMs + 300); 
  }, [playPCMChunk, getAudioClock, stopListening, startListening]);

  const { sendTextMessage, sendAbortSignal } = useWebSocket('ws://localhost:5000', handleAudioChunk, handleTextChunk);

  // This is ONLY called when Whisper finishes generating text
  const sendToBackend = useCallback((text) => {
    const textToSend = text.trim();
    if (!textToSend) return; 
    
    if (isProcessingTurnRef.current) return; 
    isProcessingTurnRef.current = true; 

    stopListening(); // Stop everything while we process

    turnMetricsRef.current.tSpeechEnd = performance.now();
    turnMetricsRef.current.tSent = performance.now();

    initAudioContext(); 
    
    // Overwrite the messy visual transcript with the perfect Whisper text
    setMessages((prev) => [...prev, { id: `${Date.now()}-user`, sender: 'User', text: textToSend }]);
    setLiveTranscript(''); 
    visualTextRef.current = '';
    
    setUserSpeaking(false);
    setAgentState('thinking');
    setStatusText('Thinking');
    
    aiMessageTextRef.current = ''; 
    const aiMessageId = `${Date.now()}-ai`;
    setMessages((prev) => [...prev, { id: aiMessageId, sender: 'AI', text: '' }]); 
    
    sendTextMessage(textToSend);

    if (fallbackUnlockTimerRef.current) window.clearTimeout(fallbackUnlockTimerRef.current);
    fallbackUnlockTimerRef.current = window.setTimeout(() => {
      if (isProcessingTurnRef.current && isConnectedRef.current) {
        console.warn(`[client] Safety fallback: Unlocking microphone.`);
        isProcessingTurnRef.current = false;
        setAgentState('listening');
        setStatusText('Listening');
        startListening();
      }
    }, 15000);

  }, [initAudioContext, sendTextMessage, stopListening, startListening]);

  const sendToBackendRef = useRef(sendToBackend);
  useEffect(() => { sendToBackendRef.current = sendToBackend; }, [sendToBackend]);

  useEffect(() => {
    // ==========================================
    // PIPELINE 1: Whisper Web Worker (The Truth)
    // ==========================================
    workerRef.current = new Worker(new URL('../workers/whisper.worker.js', import.meta.url), { type: 'module' });

    workerRef.current.onmessage = (event) => {
      const { status, data } = event.data;
      
      if (status === 'ready') {
        setStatusText('Ready');
      } else if (status === 'processing') {
        setLiveTranscript('Finalizing text...'); 
      } else if (status === 'complete') {
        const transcript = data.trim();
        
        if (isValidUtterance(transcript) && !isProcessingTurnRef.current) {
          console.log('[client] Whisper final text ready, sending to backend:', transcript);
          sendToBackendRef.current(transcript); // Trigger the swap and send
        } else {
          console.log('[client] Ignored empty/filler Whisper transcript.');
          setLiveTranscript('');
          visualTextRef.current = '';
          if (isConnectedRef.current && !isAiSpeakingRef.current) {
            startListening(); // Resume if it was just background noise
          }
        }
      } else if (status === 'error') {
        console.error("Whisper Error:", data);
        setStatusText('Whisper Error');
      }
    };

    workerRef.current.postMessage({ type: 'LOAD' });

    // ==========================================
    // PIPELINE 2: Browser STT (Visual Illusion)
    // ==========================================
    const RecognitionCtor = getSpeechRecognition();
    if (RecognitionCtor) {
      const recognition = new RecognitionCtor();
      recognition.lang = 'en-US';
      recognition.continuous = true;
      recognition.interimResults = true; 
      recognition.maxAlternatives = 1;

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

        // Add finalized chunks to the visual reference buffer
        visualTextRef.current += final;
        
        // Show the combined text on UI immediately
        const displayText = (visualTextRef.current + interim).trim();
        if (displayText) {
          setLiveTranscript(displayText);
          setUserSpeaking(true);
        }
      };

      recognition.onerror = () => {}; // Fail silently, Whisper is the real boss anyway

      // If browser cuts out after 10-15s, instantly restart it so the UI doesn't freeze
      recognition.onend = () => {
        if (isConnectedRef.current && !isAiSpeakingRef.current && !isProcessingTurnRef.current) {
          try { recognition.start(); } catch (err) {}
        }
      };

      visualRecognitionRef.current = recognition;
    }

    return () => {
      workerRef.current.terminate();
      if (visualRecognitionRef.current) {
        try { visualRecognitionRef.current.stop(); } catch (err) {}
      }
    };
  }, [startListening]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveTranscript]);

  useEffect(() => {
    isConnectedRef.current = isConnected;
    if (!isConnected) {
      stopListening();
      stopPlayback(); 
    }
  }, [isConnected, stopPlayback, stopListening]);

  useEffect(() => {
    return () => {
      clearTurnPauseTimer();
      stopListening();
      stopPlayback();
    };
  }, [stopPlayback, clearTurnPauseTimer, stopListening]);

  const toggleConnection = () => {
    if (isConnected) {
      clearTurnPauseTimer();
      stopListening();
      setIsConnected(false);
      isProcessingTurnRef.current = false; 
      setMessages([]);
      setLiveTranscript('');
      visualTextRef.current = '';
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
    
    setMessages([{ id: 'welcome', sender: 'AI', text: 'Hello! I am EchoLoop. How can I help you today?' }]);
    
    setTimeout(() => {
      setAgentState('listening');
      setStatusText('Listening');
      startListening(); // Turn on both pipelines
    }, 1000);
  };

  return (
    <div className="min-h-screen bg-linear-to-br from-slate-950 via-gray-900 to-black text-gray-100 flex items-center justify-center p-6 font-sans">
      <ScrollbarStyles />

      <div className="flex w-full max-w-6xl h-[85vh] bg-white/5 backdrop-blur-2xl border border-white/10 rounded-3xl shadow-[0_8px_32px_rgba(0,0,0,0.5)] overflow-hidden">
        <div className="flex-1 flex flex-col relative p-10">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-extrabold tracking-wide bg-clip-text text-transparent bg-linear-to-r from-cyan-400 to-blue-500">
              EchoLoop Live
            </h2>
            <p className="text-gray-400 mt-2 text-sm tracking-widest uppercase">Voice Assistant</p>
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
                USER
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
              {isConnected ? 'Disconnect Agent' : 'Connect Agent'}
            </button>
          </div>

          <div className="mt-auto font-mono text-xs text-gray-500 flex justify-between px-4 uppercase">
            <p>Connection: {isConnected ? <span className="text-emerald-400 font-bold">Live</span> : <span className="text-red-400">Offline</span>}</p>
            <p>Engine: {statusText}</p>
            <p>Mic: {isConnected ? micState : 'Off'}</p>
          </div>
        </div>

        <div className="w-[450px] bg-black/40 border-l border-white/10 p-6 flex flex-col relative z-10 shadow-inner">
          <h3 className="text-sm font-bold tracking-widest text-gray-400 uppercase mb-6 pb-4 border-b border-white/10">
            Voice Transcript
          </h3>

          <div className="glass-scroll flex-1 overflow-y-auto pr-4 flex flex-col gap-6">
            {liveTranscript ? (
              <div className="rounded-2xl border border-amber-500/20 bg-amber-900/20 p-4 text-sm text-amber-50 transition-all">
                {liveTranscript}
              </div>
            ) : null}
            {messages.length === 0 ? (
              <div className="flex h-full items-center justify-center text-gray-600 font-mono text-sm uppercase text-center px-4">
                {isConnected ? 'Listening for conversation...' : 'Connect to start conversation'}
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