# EchoLoop Details

## 1. Project Overview

EchoLoop is a voice-first conversational assistant prototype that combines:
- a React + Vite frontend for the UI and browser voice flow
- a Node.js backend for orchestration and session handling
- Google Gemini for language generation
- Piper TTS for speech synthesis
- browser-native speech recognition for microphone input

The current design is intentionally simple and stable: the browser listens with Web Speech API, the user transcript is sent to the backend, Gemini generates the reply, and Piper converts the response into PCM audio for playback in the browser.

This version is the clean native-STT architecture. Older local Whisper and custom VAD experiments are not part of the active runtime path.

---

## 2. Current Folder Structure

```text
echoloop/
├── client/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   ├── public/
│   │   └── (legacy / unused assets, if any)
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
│       │   ├── useWebSocket.js
│       │   └── legacy/
│       │       ├── useAudioRecorder.js
│       │       ├── useContinuousAudio.js
│       │       └── useNativeVAD.js
│       └── workers/
│           └── legacy/
│               └── whisper.worker.js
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
│
├── Details.md
└── README.md (if present)
```

> The active path is centered on [client/src/components/AudioInterface.jsx](client/src/components/AudioInterface.jsx). The older Whisper/VAD files are legacy and no longer part of the runtime flow.

---

## 3. Current Architecture Diagram

```text
+---------------------------------------------------------------------+
|                         Client Side (Browser / React)                |
|                                                                     |
|  +---------------------------------------------------------------+  |
|  |                       AudioInterface UI                       |  |
|  | - Connect / Disconnect                                        |  |
|  | - Listening / Thinking / Speaking states                      |  |
|  | - Live transcript display                                     |  |
|  | - Audio playback control                                      |  |
|  +---------------------------------------------------------------+  |
|                           |                                         |
|                           | Browser SpeechRecognition             |
|                           v                                         |
|  +---------------------------------------------------------------+  |
|  | Native STT (SpeechRecognition / webkitSpeechRecognition)     |  |
|  | - continuous mode                                             |  |
|  | - interim + final transcripts                                  |  |
|  | - auto restart on end                                         |  |
|  +---------------------------------------------------------------+  |
|                           |                                         |
|                           | user text / control signals             |
|                           v                                         |
|         WebSocket Connection (ws://localhost:5000)                 |
|                           |                                         |
+---------------------------|-----------------------------------------+
                            |
                            v
+---------------------------------------------------------------------+
|                      Server Side (Node.js / Express)                 |
|                                                                     |
|  +---------------------------------------------------------------+  |
|  | WebSocket Manager / API layer                                 |  |
|  | - accept transcript input                                      |  |
|  | - route text to Gemini                                        |  |
|  | - trigger Piper TTS                                           |  |
|  | - return base64 PCM audio                                     |  |
|  +---------------------------------------------------------------+  |
|                           |                                         |
|                           v                                         |
|  +---------------------------------------------------------------+  |
|  | Gemini Service                                                 |  |
|  | - chat generation                                              |  |
|  | - response text generation                                     |  |
|  +---------------------------------------------------------------+  |
|                           |                                         |
|                           v                                         |
|  +---------------------------------------------------------------+  |
|  | Piper TTS Service                                              |  |
|  | - synthesize final reply text                                  |  |
|  | - raw PCM audio output                                         |  |
|  +---------------------------------------------------------------+  |
|                           |                                         |
|                           v                                         |
|                    base64 PCM audio -> browser playback              |
+---------------------------------------------------------------------+
```

---

## 4. End-to-End Flow (Current Active Version)

### Voice Turn Flow

1. The user clicks Connect Agent in the frontend.
2. The frontend initializes the browser speech recognition session.
3. The browser keeps listening with continuous recognition and auto-restarts after each end event.
4. When the user speaks, interim and final transcript text is collected in [client/src/components/AudioInterface.jsx](client/src/components/AudioInterface.jsx).
5. When silence is detected and the transcript is valid, the app submits the transcript to the backend.
6. The backend receives the text through the websocket or chat layer and forwards it to Gemini.
7. Gemini generates the assistant response text.
8. The backend calls Piper TTS to synthesize the reply into PCM audio.
9. The browser receives the audio and plays it immediately.
10. While the AI is speaking, the microphone is paused to avoid echo and conversation overlap.
11. Once playback finishes, the system returns to the listening state and native recognition resumes.

### Current Behavior

The active implementation uses:
- browser speech recognition for input
- Gemini for reasoning and reply generation
- Piper TTS for output audio
- a simple listening / speaking / thinking turn state in the frontend

This version is intentionally designed to feel like a real voice loop without requiring a custom local ASR model.

---

## 5. Frontend Details

### Main UI

File: [client/src/components/AudioInterface.jsx](client/src/components/AudioInterface.jsx)

This is the active conversational interface.

It handles:
- connection lifecycle
- listening / speaking / thinking states
- transcript accumulation and live UI updates
- silence-triggered submission
- backend interaction
- audio playback orchestration

### Key Frontend Responsibilities

- starts the browser speech recognition session
- manages continuous recognition and restart behavior
- prevents duplicate sends while the AI is speaking or processing
- filters invalid filler-only transcripts
- plays returned PCM audio and re-enables listening afterward

### Frontend State Model

The UI transitions between these states:
- disconnected
- speaking
- thinking
- listening

These states drive the visual indicators and microphone behavior.

### Active Native STT Notes

The active implementation uses the browser Web Speech API directly:
- `SpeechRecognition` or `webkitSpeechRecognition`
- `continuous = true`
- `interimResults = true`
- `onend` auto restarts the recognizer when appropriate

This is the current production path and is the primary implementation.

### Legacy / Removed Audio Paths

The following files are legacy artifacts from earlier experimentation and are not part of the active runtime flow:
- [client/src/hooks/useAudioRecorder.js](client/src/hooks/useAudioRecorder.js)
- [client/src/hooks/useContinuousAudio.js](client/src/hooks/useContinuousAudio.js)
- [client/src/hooks/useNativeVAD.js](client/src/hooks/useNativeVAD.js)
- [client/src/workers/whisper.worker.js](client/src/workers/whisper.worker.js)

These were related to local VAD-driven capture and Whisper transcription, but the current app no longer depends on them.

---

## 6. Backend Details

### Entry Points

File: [server/src/server.js](server/src/server.js)

The backend exposes:
- health checks
- websocket handling for live conversational flow
- chat or submission endpoints for text-driven turn processing

### Backend Responsibilities

- receive user text from the frontend
- call Gemini for a response
- normalize the reply text
- run Piper to synthesize speech
- return audio to the browser for playback

### Request Flow

When a transcript is sent to the backend:
1. the frontend sends the user text
2. the backend processes the turn
3. Gemini creates the response text
4. Piper synthesizes the reply into raw PCM
5. the browser receives the audio and plays it

---

## 7. Voice Agent Details

### What the Voice Agent Does

The voice agent operates as a conversational loop:
- listens to the user through the browser mic
- converts speech to text using native browser STT
- sends transcript to Gemini
- receives a natural-language reply
- speaks the reply with Piper

### Current Voice Pipeline

Input:
- microphone input from the browser

Processing:
- native speech recognition captures transcript
- backend uses Gemini for the reply

Output:
- Piper generates speech audio
- browser playback plays the audio

### Design Intent

The assistant is designed to feel immediate and conversational while using the browser for STT and the backend for intelligence and TTS.

---

## 8. Native STT and Auto-Restart Logic

### Current State

The app uses the browser’s built-in speech recognition engine as the active input system instead of a local custom VAD or Whisper pipeline.

### Why This Was Chosen

This approach is more reliable for a prototype because it:
- avoids custom audio preprocessing complexity
- keeps the app simpler and easier to maintain
- reduces dependency on local model files and browser worklets
- works directly in the browser without a local ASR service

### Important Behavior

The recognizer is configured with:
- `continuous = true`
- `interimResults = true`
- an auto-start loop on `onend`

This means the app can keep listening without requiring manual re-initialization after each spoken turn.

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
- launches Piper with the selected model
- captures raw PCM audio output
- returns the synthesized audio for front-end playback

### Current Piper Settings

- voice model: en_US-lessac-medium
- output type: raw PCM
- frontend playback sample rate: matched to the generated audio
- payload returned to browser: base64-encoded PCM audio

### Important Note

The current implementation feeds the full reply text after normalization to Piper. This produces cleaner and more stable speech output than partial utterances.

---

## 10. Gemini Configuration

### Gemini Service

File: [server/src/services/geminiService.js](server/src/services/geminiService.js)

The backend uses the Google GenAI SDK to generate replies.

### Current Gemini Settings

- model: configurable via `GEMINI_MODEL`
- response style: concise, conversational, voice-friendly
- temperature: usually kept low and stable for voice UX
- max output tokens: set to keep replies brief and natural

### Context Handling

The app currently keeps a live Gemini chat session in the server process. That means:
- conversation continuity is preserved during a single server session
- a server restart resets the chat context
- the assistant behaves conversationally across multiple user turns while it stays running

### Important Limitation

The current flow does not persist conversation memory across restarts or deployments. For durable memory, a database or external session store would be needed.

---

## 11. Chat and Context Handling

### Current Chat Endpoint

The app primarily uses a websocket-driven turn flow, with the frontend sending transcript and receiving response audio state updates.

### Current Context Strategy

The app currently relies on:
- browser transcript tracking for the live conversation screen
- server-side Gemini session continuity for follow-up responses
- per-turn UI state transitions for speaking, thinking, and listening

### What Is Stored

- current frontend transcript buffers
- visible message list in the UI
- Gemini runtime session context during a live server instance

### What Is Not Stored Persistently

- no database-backed history
- no long-term personal memory
- no durable context across server restarts

---

## 12. Environment Variables

Required:
- `GEMINI_API_KEY`

Optional:
- `GEMINI_MODEL`
- `PORT`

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

The project is now a clean voice assistant stack built around:
- browser-native speech recognition for input capture
- backend-driven Gemini reasoning for reply generation
- Piper-based TTS for spoken output
- simple conversational turn handling and listening control

The older Whisper and custom VAD workflows are no longer part of the active runtime architecture.

---

## 15. Recommended Next Improvements

Possible next steps:
- add a more explicit turn-taking state machine for edge cases
- add graceful retry handling around Gemini and Piper
- improve transcript cleanup and submission validation
- add persistent memory for long-term conversation context
- add streaming or lower-latency playback controls
- add browser compatibility checks for speech recognition support

---

## 16. Legacy Implementation Notes

The following concepts were part of an earlier prototype direction but are no longer used in the active app:
- local Whisper transcription in the browser
- custom microphone volume / VAD detection
- audio worklet processing for live audio chunks
- browser-side local_model transcription pipeline

These legacy paths were superseded by the simpler and more stable native STT + backend Gemini + Piper architecture.
