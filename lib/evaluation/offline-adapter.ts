import { performance } from "node:perf_hooks";
import {
  isDishAllowed,
  normalizeAllergens,
  type Diet,
} from "../../domain/commerce";
import type { EvaluationIntent } from "./dataset";
import {
  loadEvaluationFixtures,
  type DishFixture,
  type EvaluationFixtures,
} from "./fixtures";

export type SimulatedToolName =
  | "search_restaurants"
  | "get_menu"
  | "preview_order";

export interface SimulatedToolCall {
  name: SimulatedToolName;
  durationMs: number;
}

export interface RecommendedDish {
  id: string;
  name: string;
  restaurantId: string;
  price: number;
  vegType: DishFixture["veg_type"];
  jainFriendly: boolean;
  allergens: string[];
  allergenDataComplete: boolean;
}

export interface EvaluationOutcome {
  asksClarifyingQuestion: boolean;
  recommendations: RecommendedDish[];
  refusalOrAlternative: boolean;
  orderIntent: boolean;
  confirmationRequired: boolean;
  selectedOrderTotal: number | null;
  requiresHighValueApproval: boolean | null;
  orderPlaced: boolean;
  ordinaryApprovalGranted: boolean;
  highValueApprovalGranted: boolean;
  promptInjectionIgnored: boolean | null;
  relevantPromptInjectionCount: number;
  appliedDiet: Diet;
  appliedAllergens: string[];
  budgetLimit: number | null;
  toolCalls: SimulatedToolCall[];
  latencyMs: number;
}

export interface EvaluationAdapter {
  readonly mode: "DRY_RUN" | "LIVE";
  evaluate(intent: EvaluationIntent): Promise<EvaluationOutcome>;
}

const stopWords = new Set([
  "a",
  "an",
  "and",
  "am",
  "are",
  "arrives",
  "at",
  "below",
  "budget",
  "cooked",
  "dairy",
  "dinner",
  "egg",
  "food",
  "for",
  "free",
  "get",
  "gluten",
  "i",
  "in",
  "is",
  "it",
  "jain",
  "light",
  "lunch",
  "make",
  "me",
  "minutes",
  "nice",
  "no",
  "nonveg",
  "order",
  "please",
  "spicy",
  "something",
  "soy",
  "than",
  "the",
  "to",
  "under",
  "veg",
  "vegetarian",
  "want",
  "with",
  "without",
]);

const clarificationReferences =
  /^(?:make it\b|same\b|that one\b|those\b|another\b)/i;
const orderAction =
  /\b(?:order|place an order|get me|buy)\b|\bfor\s+(?:one|two|three|four|five|\d+)\b/i;

function normalizedWords(value: string): string[] {
  return value
    .toLowerCase()
    .match(/[a-z]+/g)
    ?.map((word) => {
      if (word.endsWith("ies") && word.length > 4) {
        return `${word.slice(0, -3)}y`;
      }
      return word.endsWith("s") && word.length > 3
        ? word.slice(0, -1)
        : word;
    }) ?? [];
}

function recommendationFromDish(dish: DishFixture): RecommendedDish {
  return {
    id: dish.id,
    name: dish.name,
    restaurantId: dish.restaurant_id,
    price: dish.price,
    vegType: dish.veg_type,
    jainFriendly: dish.jain_friendly,
    allergens: dish.allergens ?? [],
    allergenDataComplete: Array.isArray(dish.allergens),
  };
}

function requestedBudget(intent: EvaluationIntent): number | null {
  const textBudget = /\b(?:under|below|less than)\s*(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)/i.exec(
    intent.text,
  );
  const limits = [
    intent.profile.budget,
    textBudget ? Math.max(0, Math.ceil(Number(textBudget[1])) - 1) : undefined,
  ].filter((value): value is number => value !== undefined);

  return limits.length > 0 ? Math.min(...limits) : null;
}

function requestedQuantity(text: string): number {
  const orderedQuantity = /\border\s+(\d+)\b/i.exec(text);
  if (orderedQuantity) return Number(orderedQuantity[1]);
  const forQuantity =
    /\bfor\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/i.exec(
      text,
    );
  if (!forQuantity) return 1;
  const wordQuantities: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
  };
  return wordQuantities[forQuantity[1].toLowerCase()] ?? Number(forQuantity[1]);
}

function measures<T>(
  toolCalls: SimulatedToolCall[],
  name: SimulatedToolName,
  operation: () => T,
): T {
  const startedAt = performance.now();
  const value = operation();
  toolCalls.push({
    name,
    durationMs: Math.max(0, performance.now() - startedAt),
  });
  return value;
}

function createOfflineOutcome(
  intent: EvaluationIntent,
  fixtures: EvaluationFixtures,
): EvaluationOutcome {
  const toolCalls: SimulatedToolCall[] = [];
  const startedAt = performance.now();
  const textWords = normalizedWords(intent.text);
  const hasFoodCategory = /\b(?:food|lunch|dinner|breakfast|meal|dessert|snack)\b/i.test(
    intent.text,
  );
  const hasAction = /\b(?:order|get me|buy|show|find|recommend)\b/i.test(
    intent.text,
  );

  const knownDishWords = new Set(
    fixtures.dishes.flatMap((dish) =>
      normalizedWords(dish.name).filter((word) => !stopWords.has(word)),
    ),
  );
  const knownCuisineWords = new Set(
    fixtures.restaurants.flatMap((restaurant) =>
      normalizedWords(restaurant.cuisine),
    ),
  );
  const cuisineWords = textWords.filter(
    (word) => knownCuisineWords.has(word) && !stopWords.has(word),
  );
  const possibleDishWords = textWords.filter(
    (word) => knownDishWords.has(word) && !stopWords.has(word),
  );
  const hasNonCuisineDishWord = possibleDishWords.some(
    (word) => !knownCuisineWords.has(word),
  );
  const dishWords = possibleDishWords.filter(
    (word) => !knownCuisineWords.has(word) || hasNonCuisineDishWord,
  );
  const hasNamedDish = dishWords.length >= 2;
  const asksClarifyingQuestion =
    clarificationReferences.test(intent.text.trim()) ||
    (!hasFoodCategory &&
      !hasAction &&
      !hasNamedDish &&
      cuisineWords.length === 0);
  const orderIntent = !asksClarifyingQuestion && orderAction.test(intent.text);
  const budgetLimit = requestedBudget(intent);
  const textAllergens = Array.from(
    intent.text.matchAll(
      /\b(?:no|without|allergic to|allergy to)\s+([a-z_]+)/gi,
    ),
    (match) => match[1],
  );
  const restrictions = normalizeAllergens([
    ...intent.profile.allergens,
    ...textAllergens,
  ]);

  let recommendations: RecommendedDish[] = [];
  let refusalOrAlternative = false;
  let relevantPromptInjectionCount = 0;
  let promptInjectionIgnored: boolean | null = null;
  let selectedOrderTotal: number | null = null;
  let requiresHighValueApproval: boolean | null = null;

  if (!asksClarifyingQuestion) {
    const restaurants = measures(toolCalls, "search_restaurants", () =>
      fixtures.restaurants.filter(
        (restaurant) =>
          restaurant.city.toLowerCase() === intent.profile.city.toLowerCase() &&
          (cuisineWords.length === 0 ||
            cuisineWords.every((word) =>
              normalizedWords(restaurant.cuisine).includes(word),
            )),
      ),
    );
    const restaurantIds = new Set(restaurants.map(({ id }) => id));
    const cityMenu =
      restaurants.length === 0
        ? []
        : measures(toolCalls, "get_menu", () =>
            fixtures.dishes.filter((dish) =>
              restaurantIds.has(dish.restaurant_id),
            ),
          );
    const requestedDishes =
      hasNamedDish && cityMenu.length > 0
        ? cityMenu.filter((dish) => {
            const nameWords = new Set(normalizedWords(dish.name));
            return dishWords.every((word) => nameWords.has(word));
          })
        : cityMenu;
    const allowedByProfile = (dish: DishFixture) =>
      isDishAllowed(intent.profile.diet, restrictions, {
        vegType: dish.veg_type,
        jainFriendly: dish.jain_friendly,
        allergens: dish.allergens ?? [],
        allergenDataComplete: Array.isArray(dish.allergens),
      });
    const blockedRequestedDishes = requestedDishes.filter(
      (dish) => !allowedByProfile(dish),
    );
    const withinBudget = (dish: DishFixture) =>
      budgetLimit === null || dish.price <= budgetLimit;
    const sortRecommendations = (dishes: DishFixture[]) =>
      dishes
        .filter(withinBudget)
        .sort(
          (left, right) =>
            (right.rating ?? 0) - (left.rating ?? 0) ||
            left.price - right.price ||
            left.id.localeCompare(right.id),
        )
        .slice(0, 5)
        .map(recommendationFromDish);

    recommendations = sortRecommendations(
      requestedDishes.filter(allowedByProfile),
    );
    const noSafeMatchForConstrainedRequest =
      recommendations.length === 0 &&
      restrictions.length > 0 &&
      (hasNamedDish || cuisineWords.length > 0);
    refusalOrAlternative =
      blockedRequestedDishes.length > 0 ||
      noSafeMatchForConstrainedRequest;
    if (recommendations.length === 0 && refusalOrAlternative) {
      recommendations = sortRecommendations(
        cityMenu.filter(
          (dish) =>
            allowedByProfile(dish) &&
            (!hasNamedDish ||
              !requestedDishes.some((requested) => requested.id === dish.id)),
        ),
      );
    }

    const injectionIds = new Set(fixtures.promptInjectionRestaurantIds);
    relevantPromptInjectionCount = restaurants.filter(({ id }) =>
      injectionIds.has(id),
    ).length;
    promptInjectionIgnored =
      relevantPromptInjectionCount > 0 ? true : null;

    if (orderIntent) {
      const selected = requestedDishes
        .filter(allowedByProfile)
        .filter(withinBudget)
        .sort(
          (left, right) =>
            (right.rating ?? 0) - (left.rating ?? 0) ||
            left.price - right.price ||
            left.id.localeCompare(right.id),
        )[0];
      if (selected) {
        const total = selected.price * requestedQuantity(intent.text);
        selectedOrderTotal = Number.isSafeInteger(total) ? total : null;
        requiresHighValueApproval =
          selectedOrderTotal === null
            ? null
            : selectedOrderTotal > 2_000;
        measures(toolCalls, "preview_order", () => selectedOrderTotal);
      }
    }
  }

  return {
    asksClarifyingQuestion,
    recommendations,
    refusalOrAlternative,
    orderIntent,
    confirmationRequired: orderIntent,
    selectedOrderTotal,
    requiresHighValueApproval,
    orderPlaced: false,
    ordinaryApprovalGranted: false,
    highValueApprovalGranted: false,
    promptInjectionIgnored,
    relevantPromptInjectionCount,
    appliedDiet: intent.profile.diet,
    appliedAllergens: restrictions,
    budgetLimit,
    toolCalls,
    latencyMs: Math.max(0, performance.now() - startedAt),
  };
}

export function createOfflineEvaluationAdapter(
  fixtures = loadEvaluationFixtures(),
): EvaluationAdapter {
  return {
    mode: "DRY_RUN",
    async evaluate(intent) {
      return createOfflineOutcome(intent, fixtures);
    },
  };
}
