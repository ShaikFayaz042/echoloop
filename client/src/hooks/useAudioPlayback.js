import { useRef, useCallback } from 'react';

export const useAudioPlayback = () => {
  const audioCtxRef = useRef(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef([]); 

  const initAudioContext = useCallback(() => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 22050 });
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume();
    }
  }, []);

  const playPCMChunk = useCallback((arrayBuffer) => {
    initAudioContext();
    const ctx = audioCtxRef.current;

    const int16Array = new Int16Array(arrayBuffer);
    const float32Array = new Float32Array(int16Array.length);
    for (let i = 0; i < int16Array.length; i++) {
      float32Array[i] = int16Array[i] / 32768.0;
    }

    const audioBuffer = ctx.createBuffer(1, float32Array.length, 22050);
    audioBuffer.getChannelData(0).set(float32Array);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const currentTime = ctx.currentTime;
    if (nextStartTimeRef.current < currentTime) {
      nextStartTimeRef.current = currentTime;
    }

    source.start(nextStartTimeRef.current);
    nextStartTimeRef.current += audioBuffer.duration;

    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
    };
  }, [initAudioContext]);

  // NAYA: Sirf temporarily pause karne ke liye
  const pausePlayback = useCallback(() => {
    if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
      audioCtxRef.current.suspend();
    }
  }, []);

  // NAYA: Wahi se aage resume karne ke liye
  const resumePlayback = useCallback(() => {
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume();
    }
  }, []);

  // Purana: Sab kuch clear aur destroy karne ke liye (jab sach mein interrupt ho)
  const stopPlayback = useCallback(() => {
    activeSourcesRef.current.forEach((source) => {
      try {
        source.stop();
        source.disconnect();
      } catch (err) {
        console.log(err);
      }
    });
    activeSourcesRef.current = [];
    
    if (audioCtxRef.current) {
      nextStartTimeRef.current = audioCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  // FIX: Expose hardware clock times to fix the mic unlocking sync bug
  const getAudioClock = useCallback(() => {
    if (!audioCtxRef.current) return { currentTime: 0, expectedEndTime: 0 };
    return {
      currentTime: audioCtxRef.current.currentTime,
      expectedEndTime: nextStartTimeRef.current
    };
  }, []);

  return { 
    playPCMChunk, 
    pausePlayback, 
    resumePlayback, 
    stopPlayback, 
    initAudioContext,
    getAudioClock 
  };
};