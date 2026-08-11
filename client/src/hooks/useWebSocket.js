import { useEffect, useRef, useCallback } from 'react';

export const useWebSocket = (url, onAudioChunkReceived) => {
  const socketRef = useRef(null);
  const callbackRef = useRef(onAudioChunkReceived);

  useEffect(() => {
    callbackRef.current = onAudioChunkReceived;
  }, [onAudioChunkReceived]);

  useEffect(() => {
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    socketRef.current = ws;

    ws.onopen = () => {
      console.log('Connected to EchoLoop WebSocket server');
    };

    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer && callbackRef.current) {
        callbackRef.current(event.data);
      }
    };

    ws.onclose = () => {
      console.log('Disconnected from EchoLoop WebSocket server');
    };

    return () => {
      ws.close();
    };
  }, [url]);

  const sendTextMessage = useCallback((text) => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'USER_INPUT',
        payload: text
      }));
    }
  }, []);

  const sendAbortSignal = useCallback(() => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      console.log('Sending ABORT_SIGNAL to server...');
      socketRef.current.send(JSON.stringify({
        type: 'ABORT_SIGNAL'
      }));
    }
  }, []);

  return { sendTextMessage, sendAbortSignal };
};