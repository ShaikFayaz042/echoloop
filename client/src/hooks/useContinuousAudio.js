import { useState, useRef, useCallback, useEffect } from 'react';

export const useContinuousAudio = (workerRef, onSpeechStart) => {
  const [micState, setMicState] = useState('Listening for voice...');
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const silenceTimerRef = useRef(null);
  const isRecordingRef = useRef(false);
  const audioChunksRef = useRef([]); // Now holds Float32Arrays directly
  const streamRef = useRef(null);
  const rafIdRef = useRef(null);
  const workletNodeRef = useRef(null);

  const startVAD = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      streamRef.current = stream;

      audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
      await audioContextRef.current.resume();
      
      const source = audioContextRef.current.createMediaStreamSource(stream);
      
      // 1. Setup VAD Biquad Filters (80Hz - 3400Hz)
      const highpassFilter = audioContextRef.current.createBiquadFilter();
      highpassFilter.type = 'highpass';
      highpassFilter.frequency.value = 80;

      const lowpassFilter = audioContextRef.current.createBiquadFilter();
      lowpassFilter.type = 'lowpass';
      lowpassFilter.frequency.value = 3400;

      analyserRef.current = audioContextRef.current.createAnalyser();
      analyserRef.current.fftSize = 512;
      analyserRef.current.smoothingTimeConstant = 0.2; 

      source.connect(highpassFilter);
      highpassFilter.connect(lowpassFilter);
      lowpassFilter.connect(analyserRef.current);

      // 2. Setup the AudioWorklet for real-time Float32 extraction
      await audioContextRef.current.audioWorklet.addModule('/audio-processor.js');
      const workletNode = new AudioWorkletNode(audioContextRef.current, 'audio-processor');
      workletNodeRef.current = workletNode;

      workletNode.port.onmessage = (event) => {
        // Only save audio data if the user is actively speaking
        if (isRecordingRef.current) {
          audioChunksRef.current.push(event.data);
        }
      };

      // Connect source to worklet. To prevent garbage collection in some browsers, 
      // connect it to a silent gain node that leads to the destination.
      const silentGain = audioContextRef.current.createGain();
      silentGain.gain.value = 0;
      source.connect(workletNode);
      workletNode.connect(silentGain);
      silentGain.connect(audioContextRef.current.destination);

      // 3. Monitor Volume & Manage Turns
      const monitorVolume = () => {
        if (!analyserRef.current) return;

        const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
        
        const checkVolume = () => {
          if (!analyserRef.current) return;

          analyserRef.current.getByteFrequencyData(dataArray);
          
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
          const volume = sum / dataArray.length;

          const VOLUME_THRESHOLD = 30; 
          const SILENCE_DELAY = 3000;  

          if (volume > VOLUME_THRESHOLD) {
            if (silenceTimerRef.current) {
              clearTimeout(silenceTimerRef.current);
              silenceTimerRef.current = null;
            }

            if (!isRecordingRef.current) {
              isRecordingRef.current = true;
              setMicState('Hearing you speak...');
              audioChunksRef.current = []; // Clear previous audio buffer
              onSpeechStart(); 
            }
          } else {
            if (isRecordingRef.current && !silenceTimerRef.current) {
              silenceTimerRef.current = setTimeout(() => {
                isRecordingRef.current = false;
                setMicState('Processing...');
                
                // INSTANT DECODING FIX: Merge the Float32 chunks directly
                if (audioChunksRef.current.length > 0) {
                  let totalLength = 0;
                  for (const chunk of audioChunksRef.current) {
                    totalLength += chunk.length;
                  }

                  const combinedAudio = new Float32Array(totalLength);
                  let offset = 0;
                  for (const chunk of audioChunksRef.current) {
                    combinedAudio.set(chunk, offset);
                    offset += chunk.length;
                  }

                  if (workerRef.current) {
                    workerRef.current.postMessage({ type: 'TRANSCRIBE', audio: combinedAudio });
                  }
                  
                  audioChunksRef.current = [];
                }

                setMicState('Listening for voice...');
              }, SILENCE_DELAY);
            }
          }

          rafIdRef.current = requestAnimationFrame(checkVolume);
        };

        checkVolume();
      };

      monitorVolume();
    } catch (err) {
      console.error("Microphone access denied or Worklet failed:", err);
      setMicState('Microphone blocked');
    }
  }, [workerRef, onSpeechStart]);

  const stopVAD = useCallback(() => {
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (workletNodeRef.current) {
      workletNodeRef.current.disconnect();
      workletNodeRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    
    analyserRef.current = null;
    isRecordingRef.current = false;
    audioChunksRef.current = [];
    setMicState('Listening for voice...');
  }, []);

  useEffect(() => {
    return () => stopVAD();
  }, [stopVAD]);

  return { micState, startVAD, stopVAD };
};