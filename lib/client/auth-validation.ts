export interface LoginFields {
  email: string;
  password: string;
}

export interface RegistrationFields extends LoginFields {
  fullName: string;
  city: string;
  address: string;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  defaultBudget: string;
}

export type FieldErrors = Record<string, string>;

export function validateLogin(fields: LoginFields): FieldErrors {
  const errors: FieldErrors = {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.trim())) {
    errors.email = "Enter a valid email address.";
  }
  if (!fields.password) {
    errors.password = "Enter your password.";
  } else if (fields.password.length > 128) {
    errors.password = "Password is too long.";
  }
  return errors;
}

export function validateRegistration(fields: RegistrationFields): FieldErrors {
  const errors = validateLogin(fields);
  if (fields.fullName.trim().length < 1 || fields.fullName.length > 120) {
    errors.fullName = "Enter your name (up to 120 characters).";
  }
  if (fields.password.length < 12) {
    errors.password = "Use at least 12 characters.";
  } else if (fields.password.length > 128) {
    errors.password = "Password is too long.";
  }
  if (fields.city && fields.city.length > 120) {
    errors.city = "City must be 120 characters or fewer.";
  }
  if (fields.address && fields.address.length > 500) {
    errors.address = "Address must be 500 characters or fewer.";
  }
  if (fields.defaultBudget.trim()) {
    const budget = Number(fields.defaultBudget);
    if (!Number.isInteger(budget) || budget < 0 || budget > 1_000_000) {
      errors.defaultBudget = "Enter a whole budget between 0 and 1,000,000.";
    }
  }
  return errors;
}
