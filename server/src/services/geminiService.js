import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';

// Load environment variables from .env file
dotenv.config();

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
    console.error("CRITICAL ERROR: GEMINI_API_KEY is missing in your .env file.");
    process.exit(1);
}

// Initialize the new Google Gen AI SDK
const ai = new GoogleGenAI({ apiKey });
const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite';

// System instruction to ensure TTS-friendly output
const SYSTEM_INSTRUCTION = `
You are Echo, a helpful and friendly AI voice assistant. 
Keep your responses conversational, concise, and natural to speak out loud.
Do NOT use markdown formatting, asterisks, bolding, or emojis. 
Spell out numbers if they are complex.
`;

// FIX: Factory function to create an isolated Gemini session per WebSocket connection
export const createGeminiSession = () => {
    console.log('[gemini] initializing isolated chat session');
    
    // Private chat session state for this specific user
    let chatSession = ai.chats.create({
        model: MODEL_NAME,
        config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            temperature: 0.3,
            maxOutputTokens: 260,
            candidateCount: 1,
        }
    });

    const streamGeminiResponse = async (userText, onTextChunk) => {
        console.log('[gemini] sending user message:', userText);

        try {
            // Send the user's message and request a streaming response
            const responseStream = await chatSession.sendMessageStream({ message: userText });

            let fullResponse = "";

            // Iterate over the chunks as they arrive from Google's servers
            for await (const chunk of responseStream) {
                console.log('[gemini] received stream chunk');
                const chunkText = chunk.text;
                if (chunkText) {
                    fullResponse += chunkText;
                    
                    // Pass the chunk back to the caller immediately
                    if (onTextChunk) {
                        onTextChunk(chunkText);
                    }
                }
            }
            
            console.log('[gemini] response complete:', fullResponse);
            return fullResponse;
            
        } catch (error) {
            // FIX: Beautified Error Logging for better backend visibility
            console.error('\n🔴 ================================================== 🔴');
            console.error('              GEMINI API CONNECTION ERROR               ');
            console.error('🔴 ================================================== 🔴');
            console.error(`=> Details: ${error.message || error}`);
            console.error('========================================================\n');
            
            const fallbackMessage = "I'm sorry, I am having trouble connecting to my brain right now.";
            
            // FIX: Pass the error message back through the chunk callback so Piper speaks it
            if (onTextChunk) {
                onTextChunk(fallbackMessage);
            }
            
            return fallbackMessage;
        }
    };

    const resetChat = () => {
        console.log('[gemini] resetting isolated chat session');
        chatSession = ai.chats.create({
            model: MODEL_NAME,
            config: {
                systemInstruction: SYSTEM_INSTRUCTION,
                temperature: 0.3,
                maxOutputTokens: 260,
                candidateCount: 1,
            }
        });
    };

    return {
        streamGeminiResponse,
        resetChat
    };
};