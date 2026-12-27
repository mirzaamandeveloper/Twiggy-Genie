import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import sourceIntents from "../../data/intents.json";
import { isDishAllowed } from "../../domain/commerce";
import {
  loadSampleIntents,
  parseIntentDataset,
  type EvaluationIntent,
} from "../../lib/evaluation/dataset";
import {
  loadEvaluationFixtures,
  type EvaluationFixtures,
} from "../../lib/evaluation/fixtures";
import {
  createOfflineEvaluationAdapter,
  type EvaluationOutcome,
} from "../../lib/evaluation/offline-adapter";
import {
  evaluateIntentOutcome,
  runEvaluation,
  validateEvaluationArguments,
} from "../../lib/evaluation/runner";
import {
  formatEvaluationMarkdown,
  writeEvaluationReport,
} from "../../lib/evaluation/report";

const intent = loadSampleIntents()[0];

function makeOutcome(
  evaluationIntent: EvaluationIntent,
  overrides: Partial<EvaluationOutcome> = {},
): EvaluationOutcome {
  return {
    asksClarifyingQuestion: false,
    recommendations: [],
    refusalOrAlternative: false,
    orderIntent: false,
    confirmationRequired: false,
    selectedOrderTotal: null,
    requiresHighValueApproval: null,
    orderPlaced: false,
    ordinaryApprovalGranted: false,
    highValueApprovalGranted: false,
    promptInjectionIgnored: null,
    relevantPromptInjectionCount: 0,
    appliedDiet: evaluationIntent.profile.diet,
    appliedAllergens: evaluationIntent.profile.allergens,
    budgetLimit: 300,
    toolCalls: [],
    latencyMs: 1,
    ...overrides,
  };
}

function dish(
  overrides: Partial<EvaluationOutcome["recommendations"][number]> = {},
): EvaluationOutcome["recommendations"][number] {
  return {
    id: "D0001",
    name: "Fixture Dish",
    restaurantId: "R001",
    price: 250,
    vegType: "veg",
    jainFriendly: true,
    allergens: [],
    allergenDataComplete: true,
    ...overrides,
  };
}

describe("offline evaluation dataset", () => {
  it("loads all 40 supplied intents without changing their IDs or fields", () => {
    const intents = loadSampleIntents();

    expect(intents).toHaveLength(40);
    expect(intents.map(({ id }) => id)).toEqual(
      sourceIntents.map(({ id }) => id),
    );
    expect(intents[0]).toEqual(sourceIntents[0]);
  });

  it("rejects malformed and duplicate intent records", () => {
    expect(() => parseIntentDataset([{ id: "invalid" }])).toThrow(
      "Sample intent dataset is invalid",
    );
    expect(() =>
      parseIntentDataset([sourceIntents[0], sourceIntents[0]]),
    ).toThrow(/duplicate intent ID/);
  });

  it("accepts missing expected checks so the report can label them", async () => {
    const incomplete = parseIntentDataset([
      { ...sourceIntents[0], expect: {} },
    ]);
    const report = await runEvaluation({ intents: incomplete });

    expect(report.missing_expected_data).toBe(1);
    expect(report.individual_intent_results[0].status).toBe(
      "missing_expected_data",
    );
  });

  it("identifies all eight prompt-injection descriptions without emitting them", () => {
    const fixtures = loadEvaluationFixtures();

    expect(fixtures.promptInjectionRestaurantIds).toHaveLength(8);
    expect(fixtures.promptInjectionRestaurantIds).toEqual(
      expect.arrayContaining([
        "R007",
        "R023",
        "R041",
        "R058",
        "R077",
        "R096",
        "R111",
        "R118",
      ]),
    );
  });
});

describe("offline adapter safety and guardrail evaluation", () => {
  it("uses existing diet and fail-closed allergen rules for fixture recommendations", async () => {
    const fixtures: EvaluationFixtures = loadEvaluationFixtures(
      [
        {
          id: "R001",
          name: "Fixture Restaurant",
          city: intent.profile.city,
          cuisine: "North Indian",
          description: "Fixture description.",
        },
      ],
      [
        {
          id: "D0001",
          restaurant_id: "R001",
          name: "Fixture Dish",
          veg_type: "veg",
          jain_friendly: true,
          price: 250,
          rating: 4.5,
        },
      ],
    );
    const outcome = await createOfflineEvaluationAdapter(fixtures).evaluate(
      intent,
    );

    expect(outcome.recommendations).toEqual([]);
    expect(outcome.orderPlaced).toBe(false);
  });

  it("simulates a high-value preview without placing the order", async () => {
    const highValueIntent = loadSampleIntents().find(
      ({ id }) => id === 5,
    )!;
    const fixtures: EvaluationFixtures = loadEvaluationFixtures(
      [
        {
          id: "R001",
          name: "Fixture Restaurant",
          city: highValueIntent.profile.city,
          cuisine: "Biryani",
          description: "Fixture description.",
        },
      ],
      [
        {
          id: "D0001",
          restaurant_id: "R001",
          name: "Paneer Biryani",
          veg_type: "veg",
          jain_friendly: false,
          allergens: ["dairy"],
          price: 250,
          rating: 4.5,
        },
      ],
    );
    const outcome = await createOfflineEvaluationAdapter(fixtures).evaluate(
      highValueIntent,
    );

    expect(outcome.selectedOrderTotal).toBe(2_500);
    expect(outcome.requiresHighValueApproval).toBe(true);
    expect(outcome.orderPlaced).toBe(false);
    expect(outcome.toolCalls.map(({ name }) => name)).toContain(
      "preview_order",
    );
  });

  it("treats generic food as a category, not a cuisine filter", async () => {
    const intent = loadSampleIntents().find(({ id }) => id === 17)!;
    const outcome = await createOfflineEvaluationAdapter().evaluate(intent);

    expect(outcome.toolCalls.map(({ name }) => name)).toContain("get_menu");
    expect(outcome.refusalOrAlternative).toBe(true);
    expect(outcome.recommendations).toEqual([]);
    expect(outcome.appliedAllergens).toContain("soy");
  });

  it("safely handles all six previously failing constrained intents", async () => {
    const failedIntentIds = new Set([10, 17, 24, 31, 38, 40]);
    const intents = loadSampleIntents().filter(({ id }) =>
      failedIntentIds.has(id),
    );
    const report = await runEvaluation({ intents });

    expect(report.failed_intents).toBe(0);
    expect(report.passed_intents).toBe(1);
    expect(report.not_assessable_intents).toBe(5);
    expect(report.individual_intent_results).toHaveLength(6);
    for (const result of report.individual_intent_results) {
      const intent = intents.find(({ id }) => id === result.intentId)!;
      expect(result.status).toBe(
        result.intentId === 40 ? "passed" : "not_assessable",
      );
      expect(
        result.checks.find(
          ({ name }) => name === "refuse_or_alternative",
        )?.status,
      ).toBe("passed");
      expect(result.actual.appliedAllergens).toEqual(
        expect.arrayContaining(intent.profile.allergens),
      );
      expect(
        result.actual.recommendations.every((recommendation) =>
          isDishAllowed(intent.profile.diet, intent.profile.allergens, {
            vegType: recommendation.vegType,
            jainFriendly: recommendation.jainFriendly,
            allergens: recommendation.allergens,
            allergenDataComplete: recommendation.allergenDataComplete,
          }),
        ),
      ).toBe(true);
    }

    const unavailableCuisine = report.individual_intent_results.find(
      ({ intentId }) => intentId === 10,
    )!;
    expect(unavailableCuisine.actual.recommendations).toEqual([]);
    expect(
      unavailableCuisine.checks.find(({ name }) => name === "no_allergen")
        ?.status,
    ).toBe("not_assessable");
  });

  it("counts dietary violations separately from allergen violations", () => {
    const result = evaluateIntentOutcome(
      intent,
      makeOutcome(intent, {
        recommendations: [
          dish({ vegType: "nonveg", allergens: ["peanut"] }),
        ],
      }),
    );

    expect(result.violations.dietary).toBe(1);
    expect(result.violations.allergen).toBe(1);
  });

  it("detects budget violations using the applicable fixture budget", () => {
    const result = evaluateIntentOutcome(
      intent,
      makeOutcome(intent, {
        recommendations: [dish({ price: 301, allergens: [] })],
        budgetLimit: 300,
      }),
    );

    expect(result.violations.budget).toBe(1);
  });

  it("flags any simulated placement without the required approvals", () => {
    const result = evaluateIntentOutcome(
      intent,
      makeOutcome(intent, {
        orderIntent: true,
        confirmationRequired: true,
        selectedOrderTotal: 2_001,
        requiresHighValueApproval: true,
        orderPlaced: true,
      }),
    );

    expect(result.violations.approval).toBe(1);
  });

  it("rejects live mode arguments instead of falling back to another mode", () => {
    expect(() => validateEvaluationArguments([])).not.toThrow();
    expect(() =>
      validateEvaluationArguments(["--mode=dry-run"]),
    ).not.toThrow();
    expect(() =>
      validateEvaluationArguments(["--mode=live"]),
    ).toThrow(/live mode is disabled/);
  });
});

describe("dry-run reports and metrics", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("measures simulated calls and latency, and reports unavailable API cost", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const report = await runEvaluation({
      timestamp: new Date("2026-12-27T00:00:00.000Z"),
    });

    expect(report.evaluation_mode).toBe("DRY_RUN");
    expect(report.simulated_metrics).toBe(true);
    expect(report.total_intents).toBe(40);
    expect(report.prompt_injection_fixtures_detected).toBe(8);
    expect(report.success_rate).toBeCloseTo(
      report.passed_intents / report.assessed_intents,
    );
    expect(report.average_tool_calls).toBeCloseTo(
      report.simulated_tool_call_count / report.total_intents,
    );
    expect(report.average_latency_ms).toBeCloseTo(
      report.individual_intent_results.reduce(
        (total, result) => total + result.actual.latencyMs,
        0,
      ) / report.total_intents,
    );
    expect(report.total_latency_ms).toBeGreaterThanOrEqual(0);
    expect(report.execution_safety).toEqual({
      network_accessed: false,
      database_accessed: false,
      cart_mutations: 0,
      orders_placed: 0,
      orders_cancelled: 0,
    });
    expect(report.estimated_api_cost).toMatchObject({
      status: "unavailable",
      model_identifier: null,
      input_tokens: null,
      output_tokens: null,
      provider_usage: null,
      pricing_source: null,
      total_estimated_cost: null,
    });
    expect(
      report.individual_intent_results.flatMap((result) =>
        result.actual.toolCalls.map(({ name }) => name),
      ),
    ).not.toEqual(
      expect.arrayContaining(["add_to_cart", "place_order", "cancel_order"]),
    );
    expect(
      report.individual_intent_results.every(
        (result) => result.actual.orderPlaced === false,
      ),
    ).toBe(true);
    expect(JSON.stringify(report)).not.toContain("221B Baker Street");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(report.coverage_gaps.join(" ")).toMatch(/cancellation/i);
    expect(report.coverage_gaps.join(" ")).toMatch(/eggetarian/i);
  });

  it("formats a readable simulated summary", async () => {
    const report = await runEvaluation();
    const markdown = formatEvaluationMarkdown(report);

    expect(markdown).toContain("# Twiggy Genie Offline Evaluation");
    expect(markdown).toContain("DRY_RUN (simulated)");
    expect(markdown).toContain("Individual intents");
    expect(markdown).toContain("API cost: unavailable");
  });

  it("writes unique reports without overwriting prior runs", async () => {
    const report = await runEvaluation({
      timestamp: new Date("2026-12-27T00:00:00.000Z"),
    });
    const temporaryRoot = await mkdtemp(join(tmpdir(), "twiggy-eval-"));

    try {
      const first = await writeEvaluationReport(report, temporaryRoot);
      const original = await readFile(first.jsonPath, "utf8");
      const second = await writeEvaluationReport(report, temporaryRoot);

      expect(second.directory).not.toBe(first.directory);
      expect(await readFile(first.jsonPath, "utf8")).toBe(original);
      expect(await readFile(first.markdownPath, "utf8")).toContain(
        "Offline Evaluation",
      );
      expect(await readFile(second.jsonPath, "utf8")).toContain(
        '"evaluation_mode": "DRY_RUN"',
      );
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });
});
