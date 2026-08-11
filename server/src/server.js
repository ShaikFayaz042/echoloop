import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { initChatSession, streamGeminiResponse } from './services/geminiService.js';
import { initPiperProcess, synthesizeTextToBuffer } from './services/piperService.js';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

console.log('[server] starting EchoLoop backend');

app.get('/health', (req, res) => {
  console.log('[server] health check');
  res.json({ status: 'ok', message: 'EchoLoop backend ready.' });
});

app.post('/chat', async (req, res) => {
  const { text } = req.body || {};
  if (!text || !text.trim()) {
    return res.status(400).json({ error: 'Missing text' });
  }

  console.log('[server] /chat request received', text);
  try {
    const reply = await streamGeminiResponse(text, (chunk) => {
      console.log('[server] gemini stream chunk received');
    });

    console.log('[server] generated reply', reply);

    let audioBase64 = null;
    try {
      const speechText = String(reply || '').replace(/\s+/g, ' ').trim();
      const audioBuffer = await synthesizeTextToBuffer(speechText);
      audioBase64 = audioBuffer.toString('base64');
      console.log('[server] piper audio ready', audioBase64.length);
    } catch (audioError) {
      console.error('[server] piper audio generation failed', audioError);
    }

    res.json({ reply, audioBase64, sampleRate: 22050 });
  } catch (error) {
    console.error('[server] /chat failed', error);
    res.status(500).json({ error: 'Unable to generate reply' });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`[server] Express server running on http://localhost:${PORT}`);
  console.log('[server] initializing chat session');
  initChatSession();
  console.log('[server] initializing Piper process');
  initPiperProcess(() => {});
});