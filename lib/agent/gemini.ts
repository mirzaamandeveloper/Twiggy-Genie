import "server-only";
import { parseGeminiEnvironment } from "./gemini-config";
import { createGeminiLanguageModel } from "./gemini-model";

export function getGeminiProvider() {
  const config = parseGeminiEnvironment(process.env);
  return {
    model: createGeminiLanguageModel(config),
    modelId: config.modelId,
  };
}
