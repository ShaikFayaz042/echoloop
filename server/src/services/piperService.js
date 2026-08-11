import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isWindows = process.platform === 'win32';
const PIPER_EXE = isWindows ? 'piper.exe' : 'piper';
const PIPER_PATH = path.join(__dirname, '..', '..', 'piper_tts', PIPER_EXE);
const MODEL_PATH = path.join(__dirname, '..', '..', 'piper_tts', 'en_US-lessac-medium.onnx');

let piperProcess = null;
let onAudioDataCallback = null;

export const initPiperProcess = (onAudioData) => {
    console.log('[piper] initializing Piper process');
    if (piperProcess) {
        console.warn('[piper] process is already running.');
        return;
    }

    onAudioDataCallback = onAudioData;

    try {
        piperProcess = spawn(PIPER_PATH, [
            '--model', MODEL_PATH,
            '--output-raw'
        ]);
    } catch (error) {
        console.error('[piper] failed to start process', error);
        piperProcess = null;
        return;
    }

    piperProcess.on('error', (error) => {
        console.error('[piper] process launch failed', error);
        piperProcess = null;
    });

    // Capture the raw audio chunks streaming out of Piper
    piperProcess.stdout.on('data', (chunk) => {
        console.log('[piper] audio chunk received', chunk.length);
        if (onAudioDataCallback) {
            onAudioDataCallback(chunk);
        }
    });

    piperProcess.stderr.on('data', (data) => {
        // Piper logs debug info (like processing speed) to stderr
        const message = data.toString();
        if (message.includes('error') || message.includes('Error')) {
            console.error(`Piper Error: ${message}`);
        }
    });

    piperProcess.on('close', (code) => {
        console.log(`[piper] process exited with code ${code}`);
        piperProcess = null;
    });
};

export const synthesizeText = (text) => {
    const speechText = String(text || '').replace(/\s+/g, ' ').trim();
    if (!speechText) {
        console.warn('[piper] no text provided for synthesis.');
        return;
    }

    if (!piperProcess || !piperProcess.stdin.writable) {
        console.error('[piper] process is not ready to receive text.');
        return;
    }
    console.log('[piper] synthesizing text', speechText);
    piperProcess.stdin.write(speechText + '\n');
};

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

export const stopPiper = () => {
    if (piperProcess) {
        piperProcess.kill();
        piperProcess = null;
    }
};