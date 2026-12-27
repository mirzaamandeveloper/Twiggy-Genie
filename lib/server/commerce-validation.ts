import { z } from "zod";
import { ApiError } from "./api-error";
import { allergensSchema, dietSchema } from "./validation";

const integerQuery = (minimum: number, maximum: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(minimum).max(maximum));

const decimalQuery = (minimum: number, maximum: number) =>
  z
    .string()
    .regex(/^-?\d+(?:\.\d+)?$/)
    .transform(Number)
    .pipe(z.number().finite().min(minimum).max(maximum));

const booleanQuery = z
  .enum(["true", "false"])
  .transform((value) => value === "true");

const restaurantSearchSchema = z
  .object({
    city: z.string().trim().min(1).max(120).optional(),
    cuisine: z.string().trim().min(1).max(120).optional(),
    open: booleanQuery.optional(),
    minRating: decimalQuery(0, 5).optional(),
    priceBand: integerQuery(1, 4).optional(),
    diet: dietSchema.optional(),
    allergens: allergensSchema.optional(),
    maxBudget: integerQuery(0, 1_000_000).optional(),
    maxEtaMinutes: integerQuery(1, 1_440).optional(),
    latitude: decimalQuery(-90, 90).optional(),
    longitude: decimalQuery(-180, 180).optional(),
    page: integerQuery(1, 100_000).default(1),
    limit: integerQuery(1, 100).default(20),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.latitude === undefined) !== (value.longitude === undefined)) {
      context.addIssue({
        code: "custom",
        path: ["latitude"],
        message: "Latitude and longitude must be provided together",
      });
    }
    if (
      value.maxEtaMinutes !== undefined &&
      (value.latitude === undefined || value.longitude === undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["maxEtaMinutes"],
        message: "A delivery location is required for ETA filtering",
      });
    }
  });

const menuFilterSchema = z
  .object({
    diet: dietSchema.optional(),
    allergens: allergensSchema.optional(),
    minPrice: integerQuery(0, 1_000_000).optional(),
    maxPrice: integerQuery(0, 1_000_000).optional(),
    maxSpiceLevel: integerQuery(0, 5).optional(),
    jainFriendly: booleanQuery.optional(),
    page: integerQuery(1, 100_000).default(1),
    limit: integerQuery(1, 100).default(50),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.minPrice !== undefined &&
      value.maxPrice !== undefined &&
      value.minPrice > value.maxPrice
    ) {
      context.addIssue({
        code: "custom",
        path: ["minPrice"],
        message: "Minimum price cannot exceed maximum price",
      });
    }
  });

const pageSchema = z
  .object({
    page: integerQuery(1, 100_000).default(1),
    limit: integerQuery(1, 100).default(20),
  })
  .strict();

export const addCartItemSchema = z
  .object({
    dishId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,32}$/),
    restaurantId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,32}$/).optional(),
    quantity: z.number().int().min(1).max(99).default(1),
  })
  .strict();

export const updateCartItemSchema = z
  .object({ quantity: z.number().int().min(1).max(99) })
  .strict();

export const placeOrderSchema = z
  .object({
    confirmationId: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/),
  })
  .strict();

export type RestaurantSearchInput = z.output<typeof restaurantSearchSchema>;
export type MenuFilterInput = z.output<typeof menuFilterSchema>;
export type PaginationInput = z.output<typeof pageSchema>;
export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;

function parseQuery<S extends z.ZodType>(
  params: URLSearchParams,
  schema: S,
  multiValueKeys: readonly string[] = [],
): z.output<S> {
  const input: Record<string, string | string[]> = {};
  const seen = new Set<string>();

  for (const [key, value] of params.entries()) {
    if (seen.has(key) && !multiValueKeys.includes(key)) {
      throw new ApiError(400, "INVALID_QUERY", "A query field was repeated.");
    }
    seen.add(key);
    if (multiValueKeys.includes(key)) {
      input[key] = params.getAll(key);
    } else {
      input[key] = value;
    }
  }

  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ApiError(400, "INVALID_QUERY", "One or more query fields are invalid.");
  }
  return result.data;
}

export function parseRestaurantSearchQuery(
  params: URLSearchParams,
): RestaurantSearchInput {
  return parseQuery(params, restaurantSearchSchema, ["allergens"]);
}

export function parseMenuFilterQuery(params: URLSearchParams): MenuFilterInput {
  return parseQuery(params, menuFilterSchema, ["allergens"]);
}

export function parsePaginationQuery(params: URLSearchParams): PaginationInput {
  return parseQuery(params, pageSchema);
}
