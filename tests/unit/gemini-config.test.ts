import { describe, expect, it } from "vitest";
import {
  GeminiConfigurationError,
  parseGeminiEnvironment,
} from "../../lib/agent/gemini-config";

describe("Gemini environment configuration", () => {
  it("parses the API key and model identifier", () => {
    expect(
      parseGeminiEnvironment({
        GOOGLE_GENERATIVE_AI_API_KEY: "test-key-that-is-never-logged",
        GOOGLE_GENERATIVE_AI_MODEL: "gemini-3.5-flash-lite",
      }),
    ).toEqual({
      apiKey: "test-key-that-is-never-logged",
      modelId: "gemini-3.5-flash-lite",
    });
  });

  it("reports missing variables without including any key value", () => {
    let error: unknown;
    try {
      parseGeminiEnvironment({});
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(GeminiConfigurationError);
    expect((error as Error).message).toContain(
      "GOOGLE_GENERATIVE_AI_API_KEY",
    );
    expect((error as Error).message).toContain("GOOGLE_GENERATIVE_AI_MODEL");
    expect((error as Error).message).not.toContain("test-key");
  });

  it("rejects unsafe model identifiers without echoing them", () => {
    const unsafeModel = "gemini-3.5-flash-lite\nsecret-value";
    let error: unknown;
    try {
      parseGeminiEnvironment({
        GOOGLE_GENERATIVE_AI_API_KEY: "test-key",
        GOOGLE_GENERATIVE_AI_MODEL: unsafeModel,
      });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(GeminiConfigurationError);
    expect((error as Error).message).toContain("GOOGLE_GENERATIVE_AI_MODEL");
    expect((error as Error).message).not.toContain(unsafeModel);
  });
});
