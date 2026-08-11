import React, { useEffect, useRef, useState } from 'react';

// 1. Custom Scrollbar Styling for Glassmorphism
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

const buildReply = (text) => {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return "I didn’t catch that. Please try again.";
  if (normalized.includes('hello') || normalized.includes('hi')) return 'Hello! I am EchoLoop and I am ready to help.';
  if (normalized.includes('name')) return 'I am EchoLoop, your local voice assistant.';
  if (normalized.includes('how are you')) return 'I am doing well and I am listening for your next request.';
  return `You said: ${text}. I am responding locally right now.`;
};

// 2. Main Glassmorphic UI Component
export default function AudioInterface() {
  const [isConnected, setIsConnected] = useState(false);
  const [agentState, setAgentState] = useState('disconnected');
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [messages, setMessages] = useState([]);
  const [statusText, setStatusText] = useState('Ready');
  const [liveTranscript, setLiveTranscript] = useState('');

  const recognitionRef = useRef(null);
  const isConnectedRef = useRef(false);
  const audioContextRef = useRef(null);
  const chatEndRef = useRef(null);
  const turnPauseTimerRef = useRef(null);

  useEffect(() => {
    console.log('[client] voice UI starting');
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveTranscript]);

  useEffect(() => {
    isConnectedRef.current = isConnected;
    if (!isConnected) {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setLiveTranscript('');
      setUserSpeaking(false);
      setAgentState('disconnected');
      setStatusText('Ready');
    }
  }, [isConnected]);

  useEffect(() => {
    return () => {
      if (turnPauseTimerRef.current) {
        window.clearTimeout(turnPauseTimerRef.current);
      }
      recognitionRef.current?.stop();
    };
  }, []);

  const clearTurnPauseTimer = () => {
    if (turnPauseTimerRef.current) {
      window.clearTimeout(turnPauseTimerRef.current);
      turnPauseTimerRef.current = null;
    }
  };

  const stopRecognition = () => {
    clearTurnPauseTimer();
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
  };

  const speakText = (text) => {
    console.log('[client] waiting for Piper audio for', text);
    setAgentState('speaking');
    setUserSpeaking(false);
    setStatusText('Assistant speaking');
  };

  const playPiperAudio = async (audioBase64, sampleRate = 22050) => {
    if (!audioBase64) {
      return false;
    }

    console.log('[client] playing Piper audio', audioBase64.length, 'bytes');
    if (typeof window === 'undefined') {
      return false;
    }

    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) {
        return false;
      }

      const audioContext = audioContextRef.current || new AudioContextCtor();
      audioContextRef.current = audioContext;
      await audioContext.resume();

      const binaryString = atob(audioBase64);
      const bytes = new Uint8Array(binaryString.length);
      for (let index = 0; index < binaryString.length; index += 1) {
        bytes[index] = binaryString.charCodeAt(index);
      }

      const int16Data = new Int16Array(bytes.buffer);
      const float32Data = new Float32Array(int16Data.length);
      for (let index = 0; index < int16Data.length; index += 1) {
        float32Data[index] = int16Data[index] / 32768;
      }

      const audioBuffer = audioContext.createBuffer(1, float32Data.length, sampleRate);
      audioBuffer.getChannelData(0).set(float32Data);

      const source = audioContext.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioContext.destination);

      stopRecognition();
      setAgentState('speaking');
      setUserSpeaking(false);
      setStatusText('Assistant speaking');

      source.onended = () => {
        if (isConnectedRef.current) {
          clearTurnPauseTimer();
          turnPauseTimerRef.current = window.setTimeout(() => {
            setAgentState('listening');
            setStatusText('Listening');
            if (recognitionRef.current === null) {
              startRecognition();
            }
          }, 450);
        }
      };

      source.start();

      return true;
    } catch (error) {
      console.error('[client] Piper audio playback failed', error);
      return false;
    }
  };

  const sendToBackend = async (text) => {
    console.log('[client] sending turn to backend', text);
    try {
      const response = await fetch('http://localhost:5000/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      });

      if (!response.ok) {
        throw new Error(`Backend returned ${response.status}`);
      }

      const data = await response.json();
      const reply = data.reply || 'I am here and ready to help.';
      console.log('[client] backend reply received', reply);
      if (data.audioBase64) {
        await playPiperAudio(data.audioBase64, data.sampleRate || 22050);
      }
      return reply;
    } catch (error) {
      console.error('[client] backend chat error', error);
      return buildReply(text);
    }
  };

  const startRecognition = () => {
    console.log('[client] starting speech recognition');
    const RecognitionCtor = getSpeechRecognition();
    if (!RecognitionCtor) {
      setStatusText('Speech recognition unsupported in this browser');
      return;
    }

    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }

    const recognition = new RecognitionCtor();
    recognition.lang = 'en-US';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      console.log('[client] speech recognition started');
      setStatusText('Listening');
      setAgentState('listening');
      setUserSpeaking(true);
    };

    recognition.onresult = (event) => {
      let interimTranscript = '';
      let finalTranscript = '';

      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const text = result[0].transcript.trim();
        if (result.isFinal) {
          finalTranscript += `${text} `;
        } else {
          interimTranscript += `${text} `;
        }
      }

      if (interimTranscript) {
        setLiveTranscript(interimTranscript.trim());
        setUserSpeaking(true);
        setAgentState('listening');
        setStatusText('Hearing you');
      }

      if (finalTranscript) {
        const transcript = finalTranscript.trim();
        console.log('[client] final transcript received', transcript);
        setLiveTranscript('');
        setMessages((prev) => [...prev, { id: `${Date.now()}-user`, sender: 'User', text: transcript }]);
        setUserSpeaking(false);
        setAgentState('thinking');
        setStatusText('Thinking');

        sendToBackend(transcript).then((reply) => {
          setMessages((prev) => [...prev, { id: `${Date.now()}-ai`, sender: 'AI', text: reply }]);
          speakText(reply);
        });
      }
    };

    recognition.onerror = (event) => {
      console.error('[client] speech recognition error', event.error);
      setStatusText(`Recognition error: ${event.error}`);
      setAgentState('listening');
    };

    recognition.onend = () => {
      if (isConnectedRef.current && recognitionRef.current === recognition) {
        recognition.start();
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  useEffect(() => {
    if (isConnected) {
      startRecognition();
      return () => {
        clearTurnPauseTimer();
        recognitionRef.current?.stop();
        recognitionRef.current = null;
      };
    }
  }, [isConnected]);

  const toggleConnection = () => {
    if (isConnected) {
      clearTurnPauseTimer();
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setIsConnected(false);
      setMessages([]);
      return;
    }

    console.log('[client] session started');
    setIsConnected(true);
    setAgentState('speaking');
    setUserSpeaking(false);
    setMessages([
      {
        id: 'welcome',
        sender: 'AI',
        text: 'Hello! I am EchoLoop and I am ready to help. I will respond first and then listen for your next message.'
      }
    ]);
    speakText('Hello! I am EchoLoop and I am ready to help. I will respond first and then listen for your next message.');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-gray-900 to-black text-gray-100 flex items-center justify-center p-6 font-sans">
      <ScrollbarStyles />

      <div className="flex w-full max-w-6xl h-[85vh] bg-white/5 backdrop-blur-2xl border border-white/10 rounded-3xl shadow-[0_8px_32px_rgba(0,0,0,0.5)] overflow-hidden">
        <div className="flex-1 flex flex-col relative p-10">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-extrabold tracking-wide bg-clip-text text-transparent bg-gradient-to-r from-cyan-400 to-blue-500">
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
            <p>Engine: {isConnected ? statusText : 'Disconnected'}</p>
            <p>Mic: {isConnected ? 'Listening' : 'Off'}</p>
          </div>
        </div>

        <div className="w-[450px] bg-black/40 border-l border-white/10 p-6 flex flex-col relative z-10 shadow-inner">
          <h3 className="text-sm font-bold tracking-widest text-gray-400 uppercase mb-6 pb-4 border-b border-white/10">
            Voice Transcript
          </h3>

          <div className="glass-scroll flex-1 overflow-y-auto pr-4 flex flex-col gap-6">
            {liveTranscript ? (
              <div className="rounded-2xl border border-amber-500/20 bg-amber-900/20 p-4 text-sm text-amber-50">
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