import { pipeline, env } from '@xenova/transformers';

// FIX: Tell Transformers.js to look for the model locally (e.g., in the public directory)
// This disables external downloads and restores your offline capability.
env.allowLocalModels = true;
env.allowRemoteModels = false;

class PipelineSingleton {
    static task = 'automatic-speech-recognition';
    static model = 'Xenova/whisper-tiny.en';
    static instance = null;

    static async getInstance(progress_callback = null) {
        if (this.instance === null) {
            // Initialize the pipeline and pass the progress callback
            this.instance = pipeline(this.task, this.model, { progress_callback });
        }
        return this.instance;
    }
}

// Listen for messages from the React main thread
self.addEventListener('message', async (event) => {
    const { type, audio } = event.data;

    if (type === 'LOAD') {
        console.log('[worker] whisper model loading starting');
        self.postMessage({ status: 'loading', data: 'Loading local Whisper model...' });
        
        try {
            await PipelineSingleton.getInstance(x => {
                console.log('[worker] whisper load progress', x);
                self.postMessage({ status: 'progress', data: x });
            });
            console.log('[worker] whisper model ready');
            self.postMessage({ status: 'ready', data: 'Model ready' });
        } catch (err) {
            console.error('[worker] error loading model locally:', err);
            self.postMessage({ status: 'error', data: 'Failed to load local model. Check public/models folder.' });
        }
    } 
    
    if (type === 'TRANSCRIBE') {
        console.log('[worker] whisper transcription started');
        self.postMessage({ status: 'processing', data: 'Transcribing...' });
        try {
            const transcriber = await PipelineSingleton.getInstance();
            
            // FIX: Added chunk_length_s and stride_length_s to bypass the 30-second model limit
            const result = await transcriber(audio, {
                chunk_length_s: 30,
                stride_length_s: 5
            });
            
            console.log('[worker] whisper transcription complete', result?.text);
            self.postMessage({ status: 'complete', data: result.text });
        } catch (error) {
            console.error('[worker] whisper transcription error', error);
            self.postMessage({ status: 'error', data: error.message });
        }
    }
});