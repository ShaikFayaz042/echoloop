import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isWindows = process.platform === 'win32';
const PIPER_EXE = isWindows ? 'piper.exe' : 'piper';
const PIPER_PATH = path.join(__dirname, '..', '..', 'piper_tts', PIPER_EXE);
const MODEL_PATH = path.join(__dirname, '..', '..', 'piper_tts', 'en_US-amy-medium.onnx');

// FIX: Factory function to create an isolated Piper process per connection
export const createPiperInstance = (onAudioData) => {
    console.log('[piper] initializing isolated Piper process');
    let processInstance = null;
    let currentTurnMeta = null;

    try {
        processInstance = spawn(PIPER_PATH, [
            '--model', MODEL_PATH,
            '--output-raw',
            '--length-scale', '0.8'
        ]);
    } catch (error) {
        console.error('[piper] failed to start process', error);
        return null;
    }

    processInstance.on('error', (error) => {
        console.error('[piper] process launch failed', error);
        processInstance = null;
    });

    // Capture the raw audio chunks streaming out of Piper
    processInstance.stdout.on('data', (chunk) => {
        console.log('[piper] audio chunk received', chunk.length);
        if (onAudioData) {
            onAudioData(chunk, currentTurnMeta);
            // Clear telemetry meta after the first chunk is sent
            currentTurnMeta = null; 
        }
    });

    processInstance.stderr.on('data', (data) => {
        // Piper logs debug info (like processing speed) to stderr
        const message = data.toString();
        if (message.includes('error') || message.includes('Error')) {
            console.error(`Piper Error: ${message}`);
        }
    });

    processInstance.on('close', (code) => {
        console.log(`[piper] process exited with code ${code}`);
        processInstance = null;
    });

    const synthesizeText = (text, turnMeta = null) => {
        const speechText = String(text || '').replace(/\s+/g, ' ').trim();
        if (!speechText) {
            console.warn('[piper] no text provided for synthesis.');
            return;
        }

        if (!processInstance || !processInstance.stdin.writable) {
            console.error('[piper] process is not ready to receive text.');
            return;
        }
        
        console.log('[piper] synthesizing text', speechText);
        currentTurnMeta = turnMeta;
        processInstance.stdin.write(speechText + '\n');
    };

    const stopPiper = () => {
        if (processInstance) {
            processInstance.kill();
            processInstance = null;
        }
    };

    return {
        synthesizeText,
        stopPiper
    };
};

// Kept for the legacy HTTP fallback route
export const synthesizeTextToBuffer = (text) => {
    return new Promise((resolve, reject) => {
        const speechText = String(text || '').replace(/\s+/g, ' ').trim();
        if (!speechText) {
            resolve(Buffer.alloc(0));
            return;
        }

        console.log('[piper] synthesizing text to PCM buffer', speechText);
        const chunks = [];
        const child = spawn(PIPER_PATH, ['--model', MODEL_PATH, '--output-raw'], { stdio: ['pipe', 'pipe', 'pipe'] });

        child.stdout.on('data', (chunk) => {
            chunks.push(Buffer.from(chunk));
        });

        child.stderr.on('data', (data) => {
            const message = data.toString();
            if (message.toLowerCase().includes('error')) {
                console.error('[piper] stderr', message);
            }
        });

        child.on('error', (error) => {
            console.error('[piper] buffer synthesis failed', error);
            reject(error);
        });

        child.on('close', (code) => {
            if (code !== 0) {
                console.error('[piper] buffer synthesis exited with code', code);
                reject(new Error(`Piper exited with code ${code}`));
                return;
            }

            const audioBuffer = Buffer.concat(chunks);
            console.log('[piper] PCM audio generated', audioBuffer.length, 'bytes');
            resolve(audioBuffer);
        });

        child.stdin.write(speechText + '\n');
        child.stdin.end();
    });
};