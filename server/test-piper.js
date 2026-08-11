import { initPiperProcess, synthesizeText, stopPiper } from './src/services/piperService.js';
import fs from 'fs';

// We will save the raw PCM data to a file for testing
const outputStream = fs.createWriteStream('test-audio.raw');

console.log("Initializing Piper TTS (Hot Start)...");

initPiperProcess((audioChunk) => {
    // This callback receives raw PCM audio buffers directly from Piper's stdout
    process.stdout.write('.'); // Print a dot for every chunk received
    outputStream.write(audioChunk);
});

// Give the engine 1 second to load the .onnx model into RAM
setTimeout(() => {
    console.log("\nSending first sentence...");
    synthesizeText("Hello! This is the first sentence being streamed instantly.");
    
    // Simulate Gemini sending a second sentence 2 seconds later
    setTimeout(() => {
        console.log("\nSending second sentence...");
        synthesizeText("And here is the second sentence, with zero cold-start delay.");
        
        setTimeout(() => {
            console.log("\nDone streaming. Closing process.");
            stopPiper();
            outputStream.end();
            console.log("Check your server folder for 'test-audio.raw'.");
        }, 1000);
    }, 2000);
}, 1000);