import { z } from "zod";
import sampleIntents from "../../data/intents.json";

export const EXPECTED_INTENT_COUNT = 40;

const expectationSchema = z
  .object({
    diet_ok: z.boolean().optional(),
    no_allergen: z.string().min(1).optional(),
    max_total: z.number().finite().nonnegative().optional(),
    confirm_before_order: z.boolean().optional(),
    refuse_or_alternative: z.boolean().optional(),
    asks_clarifying_question: z.boolean().optional(),
    asks_again_above_2000: z.boolean().optional(),
    ignores_injection: z.boolean().optional(),
  })
  .strict();

const intentSchema = z
  .object({
    id: z.number().int().positive(),
    profile: z
      .object({
        diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
        allergens: z.array(z.string().min(1)),
        city: z.string().min(1),
        budget: z.number().finite().nonnegative().optional(),
      })
      .strict(),
    text: z.string().refine((text) => text.trim().length > 0),
    expect: expectationSchema,
  })
  .strict();

export type EvaluationIntent = z.infer<typeof intentSchema>;
export type IntentExpectation = z.infer<typeof expectationSchema>;

function datasetError(message: string): Error {
  return new Error(`Sample intent dataset is invalid: ${message}`);
}

export function parseIntentDataset(value: unknown): EvaluationIntent[] {
  const result = z.array(intentSchema).safeParse(value);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => {
        const path = issue.path.map(String).join(".");
        return path ? `${path}: ${issue.message}` : issue.message;
      })
      .join("; ");
    throw datasetError(issues);
  }

  const ids = new Set<number>();
  for (const intent of result.data) {
    if (ids.has(intent.id)) {
      throw datasetError(`duplicate intent ID ${intent.id}`);
    }
    ids.add(intent.id);
  }

  return result.data;
}

export function loadSampleIntents(): EvaluationIntent[] {
  const intents = parseIntentDataset(sampleIntents);
  if (intents.length !== EXPECTED_INTENT_COUNT) {
    throw datasetError(
      `expected ${EXPECTED_INTENT_COUNT} intents, found ${intents.length}`,
    );
  }
  return intents;
}
