import { pipeline, env } from '@xenova/transformers';

// Tell Transformers.js to download models from the Hugging Face Hub
env.allowLocalModels = false;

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
        console.log('[worker] whisper model download starting');
        self.postMessage({ status: 'loading', data: 'Loading Whisper model...' });
        await PipelineSingleton.getInstance(x => {
            console.log('[worker] whisper download progress', x);
            self.postMessage({ status: 'progress', data: x });
        });
        console.log('[worker] whisper model ready');
        self.postMessage({ status: 'ready', data: 'Model ready' });
    } 
    
    if (type === 'TRANSCRIBE') {
        console.log('[worker] whisper transcription started');
        self.postMessage({ status: 'processing', data: 'Transcribing...' });
        try {
            const transcriber = await PipelineSingleton.getInstance();
            // Run inference on the 16kHz Float32Array audio data
            const result = await transcriber(audio);
            console.log('[worker] whisper transcription complete', result?.text);
            self.postMessage({ status: 'complete', data: result.text });
        } catch (error) {
            console.error('[worker] whisper transcription error', error);
            self.postMessage({ status: 'error', data: error.message });
        }
    }
});