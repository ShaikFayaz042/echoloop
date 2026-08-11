import { useState, useRef, useCallback } from 'react';

export const useContinuousAudio = (workerRef, onSpeechStart) => {
  const [micState, setMicState] = useState('Listening for voice...');
  const mediaRecorderRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const silenceTimerRef = useRef(null);
  const isRecordingRef = useRef(false);
  const audioChunksRef = useRef([]);
  const streamRef = useRef(null);

  const startVAD = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      streamRef.current = stream;

      audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
      await audioContextRef.current.resume();
      analyserRef.current = audioContextRef.current.createAnalyser();
      analyserRef.current.fftSize = 512;
      analyserRef.current.smoothingTimeConstant = 0.2; // Thoda aur smooth banaya taaki sudden spikes ignore hon

      const source = audioContextRef.current.createMediaStreamSource(stream);
      source.connect(analyserRef.current);

      mediaRecorderRef.current = new MediaRecorder(stream);

      mediaRecorderRef.current.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      mediaRecorderRef.current.onstop = async () => {
        if (audioChunksRef.current.length === 0) return;
        
        setMicState('Processing...');
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        audioChunksRef.current = []; 
        
        const arrayBuffer = await audioBlob.arrayBuffer();
        const audioBuffer = await audioContextRef.current.decodeAudioData(arrayBuffer);
        const float32Array = audioBuffer.getChannelData(0);
        
        if (workerRef.current) {
          workerRef.current.postMessage({ type: 'TRANSCRIBE', audio: float32Array });
        }
      };

      monitorVolume();
    } catch (err) {
      console.error("Microphone access denied:", err);
      setMicState('Microphone blocked');
    }
  }, [workerRef, onSpeechStart]);

  const monitorVolume = () => {
    if (!analyserRef.current) return;

    const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
    
    const checkVolume = () => {
      analyserRef.current.getByteFrequencyData(dataArray);
      
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
      const volume = sum / dataArray.length;

      // SETTINGS UPDATED:
      const VOLUME_THRESHOLD = 30; // 15 se 30 kar diya (kam sensitive)
      const SILENCE_DELAY = 3000;  // 1.5s se 3s kar diya

      if (volume > VOLUME_THRESHOLD) {
        if (silenceTimerRef.current) {
          clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = null;
        }

        if (!isRecordingRef.current) {
          isRecordingRef.current = true;
          setMicState('Hearing you speak...');
          // Sirf Pause trigger karega, Abort nahi!
          onSpeechStart(); 
          mediaRecorderRef.current.start();
        }
      } else {
        if (isRecordingRef.current && !silenceTimerRef.current) {
          silenceTimerRef.current = setTimeout(() => {
            isRecordingRef.current = false;
            setMicState('Listening for voice...');
            mediaRecorderRef.current.stop(); 
          }, SILENCE_DELAY);
        }
      }

      requestAnimationFrame(checkVolume);
    };

    checkVolume();
  };

  const stopVAD = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
    }
  };

  return { micState, startVAD, stopVAD };
};