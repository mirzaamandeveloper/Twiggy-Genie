import { createGoogle } from "@ai-sdk/google";
import type { GeminiEnvironment } from "./gemini-config";

export function createGeminiLanguageModel(config: GeminiEnvironment) {
  const google = createGoogle({ apiKey: config.apiKey });
  return google(config.modelId);
}
