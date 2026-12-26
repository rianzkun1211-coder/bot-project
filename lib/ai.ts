import { GoogleGenAI } from "@google/genai";

/**
 * Satu-satunya tempat client Gemini dan nama model didefinisikan.
 * Sebelumnya lima file masing-masing membuat client sendiri dan
 * menulis ulang string modelnya, jadi ganti model berarti berburu
 * ke lima tempat.
 */
export const GEMINI_MODEL = "gemini-3.5-flash-lite";

export const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
