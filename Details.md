# EchoLoop Details

## 1. Project Overview

EchoLoop is a local-first voice assistant prototype that combines:
- a React/Vite frontend for the conversational UI
- a Node/Express backend for chat orchestration
- Google Gemini for language response generation
- Piper TTS for speech synthesis
- browser speech recognition for user input

The current architecture is designed to make the assistant feel conversational: the user speaks, the browser captures the transcript, the backend asks Gemini for a reply, and the backend synthesizes speech with Piper before sending audio back to the browser.

---

## 2. Folder Structure

```text
echoloop/
├── client/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   ├── public/
│   │   └── silero_vad_legacy.onnx
│   └── src/
│       ├── App.css
│       ├── App.jsx
│       ├── index.css
│       ├── main.jsx
│       ├── assets/
│       ├── components/
│       │   └── AudioInterface.jsx
│       ├── hooks/
│       │   ├── useAudioPlayback.js
│       │   ├── useAudioRecorder.js
│       │   ├── useContinuousAudio.js
│       │   ├── useNativeVAD.js
│       │   └── useWebSocket.js
│       └── workers/
│           └── whisper.worker.js
│
├── server/
│   ├── package.json
│   ├── test-gemini.js
│   ├── test-piper.js
│   ├── piper_tts/
│   │   ├── en_US-lessac-medium.onnx
│   │   ├── en_US-lessac-medium.onnx.json
│   │   ├── libtashkeel_model.ort
│   │   └── espeak-ng-data/
│   └── src/
│       ├── server.js
│       ├── services/
│       │   ├── geminiService.js
│       │   └── piperService.js
│       └── sockets/
│           └── socketManager.js
```

---

## 3. Architecture Diagram

```text
+-----------------------------------------------------------------+
|                     Client Side (Browser / React)               |
|                                                                 |
|  +-----------------+        +--------------------------------+  |
|  |                 | Audio  |          Web Worker            |  |
|  |   React UI      | -----> | (Whisper-Tiny via Transformers)|  |
|  |                 |        | - Local STT Processing         |  |
|  | - Mic Capture   | Text   | - Runs in background           |  |
|  | - Audio Playback| <----- |                                |  |
|  | - Interruption  |        +--------------------------------+  |
|  |   Manager       |                                            |
|  +-----------------+                                            |
|           ^ |                                                   |
|Audio Stream | | Text (User Input)                               |
| (Play)      | | & Abort Signals (Interruption)                  |
+-------------|-|-------------------------------------------------+
              | |
       Bidirectional WebSocket Connection (Real-Time)
              | v
+-------------|-|-------------------------------------------------+
|                 Server Side (Node.js)                           |
|                                                                 |
|  +-----------------------------------------------------------+  |
|  |                 WebSocket Connection Manager              |  |
|  |          (Handles active streams & abort requests)        |  |
|  +-----------------------------------------------------------+  |
|           | (Text Stream)                   ^ (Audio Stream)    |
|           v                                 |                   |
|  +-------------------+             +-----------------------+    |
|  |  Gemini API       | Text Stream |      Piper TTS        |    |
|  |  Integration      | ----------> |  (Local CPU Node)     |    |
|  |  (LLM Handler)    |             |  - Text to Audio      |    |
|  +-------------------+             +-----------------------+    |
|           ^ |                                                   |
+-----------|-|---------------------------------------------------+
            | | HTTP/REST or Gemini SDK

            v |
+-------------------------+
|                         |
|    Google Gemini API    |
|                         |
+-------------------------+
```

---

## 4. How the System Works

### End-to-End Flow

1. The user clicks Connect Agent.
2. The frontend starts the speech-recognition session in the browser.
3. When the user finishes speaking, the transcript is sent to the backend.
4. The backend sends the text to Gemini.
5. Gemini returns a reply.
6. The backend runs Piper to synthesize the reply into audio.
7. The frontend receives the base64-encoded PCM audio and plays it.
8. After playback ends, the assistant returns to the listening state.

### Current Behavior

The current implementation uses:
- browser speech recognition for input
- Gemini for intelligent replies
- Piper for spoken output

The app is therefore a voice UI around a backend-driven LLM + TTS pipeline.

---

## 5. Frontend Details

### Main UI

File: [client/src/components/AudioInterface.jsx](client/src/components/AudioInterface.jsx)

This file is the main conversational interface.

It handles:
- connection state
- assistant/user speaking states
- transcript display
- speech recognition lifecycle
- backend requests
- audio playback

### Key Frontend Responsibilities

- starts and stops the browser microphone input flow
- displays live interim transcript text
- sends final transcripts to the backend endpoint
- plays Piper-generated audio in the browser
- updates the UI state between speaking, thinking, and listening

### Frontend State Model

The UI toggles between these states:
- disconnected
- speaking
- thinking
- listening

These states drive the visual animation and the control of speech recognition.

### Frontend Notes

The frontend also contains legacy hooks and workers for more advanced audio processing:
- [client/src/hooks/useNativeVAD.js](client/src/hooks/useNativeVAD.js)
- [client/src/workers/whisper.worker.js](client/src/workers/whisper.worker.js)

These are not the primary path in the current build, but they show the earlier direction of the project toward local speech handling.

---

## 6. Backend Details

### Express Entry Point

File: [server/src/server.js](server/src/server.js)

The server exposes:
- GET /health for health checks
- POST /chat for turn processing

### Backend Responsibilities

- receive user text from the frontend
- call Gemini for a response
- synthesize the answer using Piper
- return audio data to the frontend

### Request Flow

When a request arrives at /chat:
1. the backend reads the incoming text
2. it calls Gemini
3. it normalizes the reply text
4. it generates audio with Piper
5. it returns the reply plus base64 audio to the browser

---

## 7. Voice Agent Details

### What the Voice Agent Does

The voice agent acts as a conversational loop:
- listens to the user
- transforms speech into text
- sends the text to Gemini
- receives a natural language answer
- speaks that answer back with Piper

### Current Voice Pipeline

Input:
- microphone input from the browser

Processing:
- browser speech recognition captures transcripts
- backend uses Gemini to produce replies

Output:
- Piper TTS generates speech audio
- browser playback plays the audio

### Design Intent

The assistant is built to feel like a lightweight, local voice experience while still using cloud-based language generation.

---

## 8. VAD and Speech Detection

### Current State

The current voice assistant does not use the older custom VAD path as the main input flow. Instead, it uses the browser’s built-in Web Speech API.

### Legacy VAD Implementation

File: [client/src/hooks/useNativeVAD.js](client/src/hooks/useNativeVAD.js)

This older hook tries to detect speech by monitoring microphone volume and then sending recorded audio to a later transcription stage. It includes:
- getUserMedia for microphone access
- AudioContext and analyser node
- volume threshold detection
- silence timer logic
- MediaRecorder-based buffer capture

### Why It Exists

It was originally designed for a more local-first setup where:
- speech would be detected in the browser
- audio chunks would be passed to a Whisper-based pipeline

### Current Reality

The active UI no longer depends on this VAD hook for the main conversation loop. The current flow is simpler and more stable:
- browser speech recognition controls input
- backend handles AI response and TTS

### Whisper Worker

File: [client/src/workers/whisper.worker.js](client/src/workers/whisper.worker.js)

This worker is a legacy/transitional component meant to run Whisper locally in the browser using Transformers.js. It supports:
- model loading
- transcription jobs
- progress reporting

It is present in the project but is not the active path in the current UI.

---

## 9. Piper Configuration

### Piper Binary Location

The TTS engine is stored under [server/piper_tts](server/piper_tts)

Key assets:
- [server/piper_tts/en_US-lessac-medium.onnx](server/piper_tts/en_US-lessac-medium.onnx)
- [server/piper_tts/en_US-lessac-medium.onnx.json](server/piper_tts/en_US-lessac-medium.onnx.json)
- [server/piper_tts/espeak-ng-data](server/piper_tts/espeak-ng-data)

### Piper Service

File: [server/src/services/piperService.js](server/src/services/piperService.js)

The service:
- locates the Piper executable
- launches Piper with the model path
- uses the raw-output mode
- receives synthesized PCM data
- returns the audio as a buffer for the frontend

### Current Piper Settings

- voice model: en_US-lessac-medium
- output mode: raw PCM
- sample rate used by the frontend: 22050
- payload returned to browser: base64-encoded PCM audio

### Important Note

The current implementation uses a full reply text passed to Piper after normalization. This makes the speech output more reliable than feeding partial or malformed text.

---

## 10. Gemini Configuration

### Gemini Service

File: [server/src/services/geminiService.js](server/src/services/geminiService.js)

The backend uses the Google GenAI SDK to generate replies.

### Current Gemini Settings

- model: gemini-3.5-flash (configurable via GEMINI_MODEL)
- system instruction: concise, conversational, voice-friendly responses
- temperature: 0.3
- max output tokens: 260
- candidate count: 1

### Context Handling

The current implementation keeps a chat session inside the server process using the Gemini chat API. That means:
- conversation history is preserved across turns during the same server lifetime
- restarting the server resets the chat context
- the assistant can stay conversational over multiple turns

### Important Limitation

The current flow does not persist chat history across server restarts or separate deployments. If long-term memory is required, a durable store or explicit message history storage would be needed.

---

## 11. Chat and Context Handling

### Current Chat Endpoint

The main endpoint is POST /chat.

Request body:
```json
{
  "text": "What is the weather like?"
}
```

Response body:
```json
{
  "reply": "Here is the answer",
  "audioBase64": "...",
  "sampleRate": 22050
}
```

### Current Context Strategy

The app currently uses:
- the Gemini chat session for turn-by-turn continuity
- a lightweight frontend transcript list for visible conversation history

### What Is Stored

- the user’s latest transcript is appended to the frontend message list
- the assistant reply is appended to the same list
- the Gemini backend maintains memory in the live chat session

### What Is Not Stored Persistently

- no database-backed conversation history
- no durable memory across server restarts
- no long-term user profile state

---

## 12. Environment Variables

Required:
- GEMINI_API_KEY

Optional:
- GEMINI_MODEL
- PORT

Example:
```env
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-3.5-flash
PORT=5000
```

---

## 13. Runtime Notes

### Frontend Run

From [client](client):
```bash
npm install
npm run dev
```

### Backend Run

From [server](server):
```bash
npm install
npm run dev
```

### Expected Ports

- frontend: Vite dev server
- backend: http://localhost:5000

---

## 14. Current Architecture Summary

The project is currently a lightweight voice assistant stack built around:
- browser-based microphone capture
- backend-driven Gemini reasoning
- Piper-based speech synthesis
- simple conversational turn handling

It is a strong foundation for a local-first voice app, but it still depends on the browser for input capture and the backend for intelligence and speech output.

---

## 15. Recommended Next Improvements

Possible next steps:
- add a more robust turn-taking state machine
- replace browser speech recognition with a more controllable local ASR option
- add persistent conversation memory
- add retry/error handling for Piper and Gemini
- add a better latency pipeline with streaming audio playback
