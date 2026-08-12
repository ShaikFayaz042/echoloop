import { WebSocketServer } from 'ws';
// FIX: Import the new factory function to create isolated chat sessions
import { createGeminiSession } from '../services/geminiService.js';
import { createPiperInstance } from '../services/piperService.js'; 

export const initWebSocketServer = (server) => {
  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws) => {
    console.log('[Telemetry] Client connected to WebSocket.');

    let currentSessionId = 0; // Incremented on abort to cancel older streams

    // Initialize an isolated Piper process exclusively for this WebSocket connection
    const piper = createPiperInstance((audioChunk, turnMeta) => {
      if (ws.readyState === ws.OPEN) {
        if (turnMeta) {
          const now = performance.now();
          const piperGenTime = (now - turnMeta.piperStart).toFixed(2);
          const totalElapsed = (now - turnMeta.t0).toFixed(2);
          console.log(`[Telemetry] [Backend] Piper generated audio chunk (${audioChunk.length} bytes) in ${piperGenTime}ms | Total elapsed: ${totalElapsed}ms`);
        }
        
        ws.send(audioChunk);
      }
    });

    // FIX: Initialize an isolated Gemini AI memory exclusively for this WebSocket connection
    const gemini = createGeminiSession();
    
    let sentenceBuffer = '';

    ws.on('message', async (data) => {
      try {
        const message = JSON.parse(data.toString());

        if (message.type === 'ABORT_SIGNAL') {
          console.log('[Telemetry] RECEIVED ABORT SIGNAL: Cancelling current generation.');
          currentSessionId++; 
          sentenceBuffer = '';
          return;
        }

        if (message.type === 'USER_INPUT') {
          const userText = message.payload;
          const t0 = performance.now(); 
          console.log('--------------------------------------------------');
          console.log(`[Telemetry] [Backend] USER_INPUT received: "${userText}" at t=0ms`);

          const sessionForThisTurn = ++currentSessionId;
          sentenceBuffer = '';

          console.log(`[Telemetry] [Backend] Calling Gemini API at +${(performance.now() - t0).toFixed(2)}ms`);
          const geminiStart = performance.now();

          // FIX: Call streamGeminiResponse on the isolated instance
          await gemini.streamGeminiResponse(userText, (textChunk) => {
            if (sessionForThisTurn !== currentSessionId) return;

            if (sentenceBuffer === '') {
              console.log(`[Telemetry] [Backend] First Gemini text chunk received in ${(performance.now() - geminiStart).toFixed(2)}ms`);
            }

            if (ws.readyState === ws.OPEN) {
              ws.send(JSON.stringify({
                type: 'AI_TEXT_CHUNK',
                payload: textChunk
              }));
            }

            sentenceBuffer += textChunk;

            // Smarter sentence boundary regex
            const sentenceEndRegex = /(?<!\b(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|Prof|vs|etc|ie|eg))([^.?!]+[.?!]+(?=\s|$))/gi;
            
            let match;
            let lastIndex = 0;

            while ((match = sentenceEndRegex.exec(sentenceBuffer)) !== null) {
              const sentence = match[0].trim();
              if (sentence && sessionForThisTurn === currentSessionId) {
                console.log(`[Telemetry] [Backend] Sentence boundary reached: "${sentence}" at +${(performance.now() - t0).toFixed(2)}ms`);
                const piperStart = performance.now();
                piper.synthesizeText(sentence, { t0, piperStart });
              }
              lastIndex = sentenceEndRegex.lastIndex;
            }

            sentenceBuffer = sentenceBuffer.substring(lastIndex);
          });

          if (sentenceBuffer.trim() && sessionForThisTurn === currentSessionId) {
            const finalSentence = sentenceBuffer.trim();
            console.log(`[Telemetry] [Backend] Final sentence chunk: "${finalSentence}" at +${(performance.now() - t0).toFixed(2)}ms`);
            const piperStart = performance.now();
            piper.synthesizeText(finalSentence, { t0, piperStart });
            sentenceBuffer = '';
          }
        }
      } catch (err) {
        console.error('[Telemetry] Error handling WebSocket message:', err);
      }
    });

    ws.on('close', () => {
      console.log('[Telemetry] Client disconnected.');
      // Clean up the dedicated Piper process to prevent memory leaks
      piper.stopPiper();
    });
  });

  return wss;
};