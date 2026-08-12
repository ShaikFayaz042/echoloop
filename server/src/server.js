import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer } from 'http';
// FIX: Import the new factory function instead of the removed direct export
import { createGeminiSession } from './services/geminiService.js';
import { synthesizeTextToBuffer } from './services/piperService.js';
import { initWebSocketServer } from './sockets/socketManager.js';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

console.log('[server] starting EchoLoop backend');

app.get('/health', (req, res) => {
  console.log('[server] health check');
  res.json({ status: 'ok', message: 'EchoLoop backend ready.' });
});

// Create the HTTP server explicitly so we can attach WebSockets
const server = createServer(app);

// Audio routing and Piper instances are now delegated to socketManager.js for per-session isolation.
initWebSocketServer(server);

// Keep the legacy POST route as a fallback (optional)
app.post('/chat', async (req, res) => {
  const { text } = req.body || {};
  if (!text || !text.trim()) return res.status(400).json({ error: 'Missing text' });

  try {
    // FIX: Instantiate a temporary Gemini session for this legacy HTTP request
    const gemini = createGeminiSession();
    
    // Call the method on the newly created instance
    const reply = await gemini.streamGeminiResponse(text, () => {});
    const speechText = String(reply || '').replace(/\s+/g, ' ').trim();
    
    // Note: This still uses the slow one-off buffer method for HTTP fallbacks
    const audioBuffer = await synthesizeTextToBuffer(speechText);
    res.json({ reply, audioBase64: audioBuffer.toString('base64'), sampleRate: 22050 });
  } catch (error) {
    console.error('[server] /chat failed', error);
    res.status(500).json({ error: 'Unable to generate reply' });
  }
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`[server] Express & WebSocket server running on port ${PORT}`);
});