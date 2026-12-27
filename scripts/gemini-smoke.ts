import { loadEnvConfig } from "@next/env";
import { generateText } from "ai";
import { GeminiConfigurationError, parseGeminiEnvironment } from "../lib/agent/gemini-config";
import { createGeminiLanguageModel } from "../lib/agent/gemini-model";
import { safeErrorSummary } from "../lib/server/errors";

const silentLogger = {
  info: () => {},
  error: () => {},
};

async function main(): Promise<void> {
  loadEnvConfig(process.cwd(), true, silentLogger, true);

  const configuredModel = process.env.GOOGLE_GENERATIVE_AI_MODEL?.trim();
  const safeModelId =
    configuredModel &&
    configuredModel.length <= 128 &&
    /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(configuredModel)
      ? configuredModel
      : "unavailable";

  console.log(`Model identifier: ${safeModelId}`);

  try {
    const config = parseGeminiEnvironment(process.env);
    const model = createGeminiLanguageModel(config);

    await generateText({
      model,
      prompt: "Reply with exactly: Twiggy Genie is ready.",
      maxOutputTokens: 32,
      maxRetries: 0,
    });

    console.log("Provider connection: PASS");
  } catch (error) {
    console.log("Provider connection: FAIL");
    const message =
      error instanceof GeminiConfigurationError
        ? error.message
        : `Gemini request failed (${safeErrorSummary(error)}).`;
    console.log(`Error: ${message}`);
    process.exitCode = 1;
  }
}

void main();
