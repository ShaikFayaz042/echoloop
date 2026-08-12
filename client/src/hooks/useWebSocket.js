import { useEffect, useRef, useCallback } from 'react';

export const useWebSocket = (url, onAudioChunkReceived, onTextChunkReceived) => {
  const socketRef = useRef(null);
  const audioCallbackRef = useRef(onAudioChunkReceived);
  const textCallbackRef = useRef(onTextChunkReceived);
  const reconnectTimeoutRef = useRef(null);

  useEffect(() => {
    audioCallbackRef.current = onAudioChunkReceived;
    textCallbackRef.current = onTextChunkReceived;
  }, [onAudioChunkReceived, onTextChunkReceived]);

  useEffect(() => {
    let isMounted = true;

    const connect = () => {
      const ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      socketRef.current = ws;

      ws.onopen = () => {
        console.log('Connected to EchoLoop WebSocket server');
        if (reconnectTimeoutRef.current) {
          clearTimeout(reconnectTimeoutRef.current);
          reconnectTimeoutRef.current = null;
        }
      };

      ws.onmessage = (event) => {
        // Handle Audio Binary Data
        if (event.data instanceof ArrayBuffer && audioCallbackRef.current) {
          audioCallbackRef.current(event.data);
        } 
        // Handle Live Text JSON Data
        else if (typeof event.data === 'string') {
          try {
            const parsed = JSON.parse(event.data);
            if (parsed.type === 'AI_TEXT_CHUNK' && textCallbackRef.current) {
              textCallbackRef.current(parsed.payload);
            }
          } catch (e) {
            console.error("Failed to parse WebSocket text message", e);
          }
        }
      };

      ws.onclose = () => {
        console.log('Disconnected from EchoLoop WebSocket server. Reconnecting in 3 seconds...');
        if (isMounted) {
          reconnectTimeoutRef.current = setTimeout(() => {
            connect();
          }, 3000);
        }
      };
    };

    connect();

    return () => {
      isMounted = false;
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
      if (socketRef.current) socketRef.current.close();
    };
  }, [url]);

  const sendTextMessage = useCallback((text) => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: 'USER_INPUT', payload: text }));
    }
  }, []);

  const sendAbortSignal = useCallback(() => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: 'ABORT_SIGNAL' }));
    }
  }, []);

  return { sendTextMessage, sendAbortSignal };
};