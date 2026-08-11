import { streamGeminiResponse, initChatSession } from './src/services/geminiService.js';

async function runTest() {
    console.log("Initializing Chat...");
    initChatSession();

    console.log("\nUser: Explain how airplanes fly in two sentences.");
    console.log("Echo (Streaming):");
    
    // We pass a callback to print each chunk exactly as it arrives
    await streamGeminiResponse("Explain how airplanes fly in two sentences.", (chunk) => {
        process.stdout.write(chunk);
    });
    
    console.log("\n\nUser: What was the question I just asked you?");
    console.log("Echo (Streaming):");
    
    // Testing if the conversation history works
    await streamGeminiResponse("What was the question I just asked you?", (chunk) => {
        process.stdout.write(chunk);
    });
    
    console.log("\n\nTest complete!");
}

runTest();