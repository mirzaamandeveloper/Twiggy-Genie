import { z } from "zod";

export const dietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);

export const allergenSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .transform((value) => value.toLowerCase().replace(/\s+/g, "_"))
  .refine((value) => /^[a-z][a-z0-9_-]*$/.test(value));

export const allergensSchema = z
  .array(allergenSchema)
  .max(32)
  .superRefine((allergens, context) => {
    if (new Set(allergens).size !== allergens.length) {
      context.addIssue({
        code: "custom",
        message: "Allergens must be unique",
      });
    }
  });

const emailSchema = z
  .string()
  .trim()
  .max(320)
  .email()
  .transform((email) => email.toLowerCase());

const citySchema = z.string().trim().min(1).max(120);
const addressSchema = z.string().trim().min(1).max(500);
const budgetSchema = z.number().int().min(0).max(1_000_000);
const latitudeSchema = z.number().finite().min(-90).max(90);
const longitudeSchema = z.number().finite().min(-180).max(180);

export const registrationSchema = z
  .object({
    fullName: z.string().trim().min(1).max(120),
    email: emailSchema,
    password: z.string().min(12).max(128),
    city: citySchema.optional(),
    address: addressSchema.optional(),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    diet: dietSchema.default("veg"),
    allergens: allergensSchema.default([]),
    defaultBudget: budgetSchema.default(500),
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
  });

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1).max(128),
  })
  .strict();

export const profileUpdateSchema = z
  .object({
    fullName: z.string().trim().min(1).max(120).optional(),
    city: citySchema.nullable().optional(),
    address: addressSchema.nullable().optional(),
    latitude: latitudeSchema.nullable().optional(),
    longitude: longitudeSchema.nullable().optional(),
    diet: dietSchema.optional(),
    allergens: allergensSchema.optional(),
    defaultBudget: budgetSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (Object.keys(value).length === 0) {
      context.addIssue({
        code: "custom",
        message: "At least one profile field is required",
      });
    }
    if (
      (value.latitude === undefined) !==
      (value.longitude === undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["latitude"],
        message: "Latitude and longitude must be updated together",
      });
    }
  });

export const evaluationTokenSchema = z
  .object({
    diet: dietSchema,
    allergens: allergensSchema.default([]),
    city: citySchema,
    budget: budgetSchema,
  })
  .strict();

export type RegistrationInput = z.infer<typeof registrationSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
export type EvaluationTokenInput = z.infer<typeof evaluationTokenSchema>;
