import { WebSocketServer } from 'ws';
import { streamGeminiResponse } from '../services/geminiService.js';
import { synthesizeText } from '../services/piperService.js';

export const initWebSocketServer = (server, onAudioDataRegister) => {
  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws) => {
    console.log('Client connected to WebSocket.');

    let currentSessionId = 0; // Incremented on abort to cancel older streams

    onAudioDataRegister((audioChunk) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(audioChunk);
      }
    });

    let sentenceBuffer = '';

    ws.on('message', async (data) => {
      try {
        const message = JSON.parse(data.toString());

        if (message.type === 'ABORT_SIGNAL') {
          console.log('RECEIVED ABORT SIGNAL: Cancelling current generation.');
          currentSessionId++; // Invalidate ongoing stream callbacks
          sentenceBuffer = '';
          return;
        }

        if (message.type === 'USER_INPUT') {
          const userText = message.payload;
          console.log(`Received from client: "${userText}"`);

          const sessionForThisTurn = ++currentSessionId;
          sentenceBuffer = '';

          await streamGeminiResponse(userText, (textChunk) => {
            // If user interrupted during streaming, ignore older chunks
            if (sessionForThisTurn !== currentSessionId) {
              return;
            }

            sentenceBuffer += textChunk;

            const sentenceEndRegex = /([^.?!]+[.?!]+)/g;
            let match;
            let lastIndex = 0;

            while ((match = sentenceEndRegex.exec(sentenceBuffer)) !== null) {
              const sentence = match[0].trim();
              if (sentence && sessionForThisTurn === currentSessionId) {
                console.log(`Synthesizing sentence: "${sentence}"`);
                synthesizeText(sentence);
              }
              lastIndex = sentenceEndRegex.lastIndex;
            }

            sentenceBuffer = sentenceBuffer.substring(lastIndex);
          });

          if (sentenceBuffer.trim() && sessionForThisTurn === currentSessionId) {
            console.log(`Synthesizing final chunk: "${sentenceBuffer.trim()}"`);
            synthesizeText(sentenceBuffer.trim());
            sentenceBuffer = '';
          }
        }
      } catch (err) {
        console.error('Error handling WebSocket message:', err);
      }
    });

    ws.onclose = () => {
      console.log('Client disconnected.');
    };
  });

  return wss;
};