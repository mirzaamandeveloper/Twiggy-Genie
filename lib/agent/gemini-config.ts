import { z } from "zod";

const apiKeyVariable = "GOOGLE_GENERATIVE_AI_API_KEY";
const modelVariable = "GOOGLE_GENERATIVE_AI_MODEL";

const geminiEnvironmentSchema = z.object({
  [apiKeyVariable]: z.string().trim().min(1).max(4_096),
  [modelVariable]: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/),
});

export interface GeminiEnvironment {
  apiKey: string;
  modelId: string;
}

export class GeminiConfigurationError extends Error {
  constructor(invalidVariables: string[]) {
    super(
      `Gemini configuration is missing or invalid. Check ${invalidVariables.join(", ")}.`,
    );
    this.name = "GeminiConfigurationError";
  }
}

export function parseGeminiEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
): GeminiEnvironment {
  const result = geminiEnvironmentSchema.safeParse({
    [apiKeyVariable]: environment[apiKeyVariable],
    [modelVariable]: environment[modelVariable],
  });

  if (!result.success) {
    const invalidVariables = [
      ...new Set(
        result.error.issues.flatMap((issue) => {
          const variable = issue.path[0];
          return variable === apiKeyVariable || variable === modelVariable
            ? [variable]
            : [];
        }),
      ),
    ];
    throw new GeminiConfigurationError(invalidVariables);
  }

  return {
    apiKey: result.data[apiKeyVariable],
    modelId: result.data[modelVariable],
  };
}
