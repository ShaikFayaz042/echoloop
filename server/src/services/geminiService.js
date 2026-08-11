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

// We use the Chats module to maintain conversation history automatically
let chatSession = null;

export const initChatSession = () => {
    console.log('[gemini] initializing chat session');
    chatSession = ai.chats.create({
        model: MODEL_NAME,
        config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            temperature: 0.3,
            maxOutputTokens: 260,
            candidateCount: 1,
        }
    });
    console.log('[gemini] chat session initialized');
};

export const streamGeminiResponse = async (userText, onTextChunk) => {
    console.log('[gemini] sending user message', userText);
    if (!chatSession) {
        initChatSession();
    }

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
        
        console.log('[gemini] response complete', fullResponse);
        return fullResponse;
    } catch (error) {
        console.error('[gemini] error communicating with Gemini API:', error);
        return "I'm sorry, I am having trouble connecting to my brain right now.";
    }
};

export const resetChat = () => {
    chatSession = null;
    initChatSession();
};