import { useState, useRef, useCallback } from 'react';

export const useNativeVAD = (onSpeechStart, onSpeechEnd) => {
  const [vadState, setVadState] = useState('Idle');
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const streamRef = useRef(null);
  const silenceTimerRef = useRef(null);
  const audioChunksRef = useRef([]);
  const isSpeakingRef = useRef(false);

  const startVAD = useCallback(async () => {
    try {
      // FIX 1: Added hardware AEC and Noise Suppression
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      streamRef.current = stream;
      audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)();
      
      const source = audioContextRef.current.createMediaStreamSource(stream);
      
      // FIX 2: Implement Biquad Filters for human voice isolation (80Hz - 3400Hz)
      const highpassFilter = audioContextRef.current.createBiquadFilter();
      highpassFilter.type = 'highpass';
      highpassFilter.frequency.value = 80; // Cut off AC rumble/wind

      const lowpassFilter = audioContextRef.current.createBiquadFilter();
      lowpassFilter.type = 'lowpass';
      lowpassFilter.frequency.value = 3400; // Cut off high-pitched noise

      analyserRef.current = audioContextRef.current.createAnalyser();
      analyserRef.current.fftSize = 512;
      analyserRef.current.smoothingTimeConstant = 0.2; // Added smoothing to ignore sudden audio spikes

      // Connect pipeline: source -> highpass -> lowpass -> analyser
      source.connect(highpassFilter);
      highpassFilter.connect(lowpassFilter);
      lowpassFilter.connect(analyserRef.current);

      const bufferLength = analyserRef.current.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      // Record audio for Whisper
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      mediaRecorder.start(100); // collect chunks every 100ms

      const checkVolume = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < bufferLength; i++) sum += dataArray[i];
        let averageVolume = sum / bufferLength;

        // Threshold for speech (adjust between 10-30 based on mic)
        if (averageVolume > 15) {
          if (!isSpeakingRef.current) {
            isSpeakingRef.current = true;
            setVadState('Hearing user speech...');
            onSpeechStart(); // Pause AI
          }
          // Reset silence timer because user is talking
          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          
          silenceTimerRef.current = setTimeout(() => {
            // 3 Seconds of silence detected -> Send to Whisper
            isSpeakingRef.current = false;
            setVadState('Processing speech...');
            
            mediaRecorder.stop();
            const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
            onSpeechEnd(audioBlob); // Send Blob to your Whisper function
            
            audioChunksRef.current = []; // clear buffer
            mediaRecorder.start(100); // restart recording
          }, 3000); // 3 SECONDS RULE
        }
        requestAnimationFrame(checkVolume);
      };

      checkVolume();
      setVadState('Listening...');

    } catch (err) {
      console.error("Mic access denied or error:", err);
      setVadState('Error connecting Mic');
    }
  }, [onSpeechStart, onSpeechEnd]);

  const stopVAD = () => {
    if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
    if (audioContextRef.current) audioContextRef.current.close();
    setVadState('Idle');
  };

  return { vadState, startVAD, stopVAD };
};