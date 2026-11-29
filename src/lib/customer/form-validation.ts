import { z } from "zod";
import { passwordCreationError } from "./password";

export const emailInput = z.string().trim().max(254).email().toLowerCase();
export const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const validPhone = (value: string) => /^[+\d\s()-]+$/.test(value) && /^\d{10,15}$/.test(value.replace(/\D/g, ""));
export const profileInput = z.object({
  firstName: z.string().trim().max(100),
  lastName: z.string().trim().max(100),
  phone: z.string().trim().max(32).refine((value) => !value || validPhone(value)),
});

export type AccountFieldCode =
  | "required" | "emailRequired" | "emailInvalid" | "emailUnchanged" | "emailUnavailable"
  | "phoneInvalid" | "tooShort" | "tooLong" | "invalid" | "orderNumberInvalid"
  | "passwordRequired" | "passwordIncorrect" | "passwordUnchanged" | "confirmationRequired" | NonNullable<ReturnType<typeof passwordCreationError>>;
export type AccountFieldErrors = Record<string, AccountFieldCode>;

export function emailFieldError(value: unknown): AccountFieldCode | null {
  if (typeof value !== "string" || !value.trim()) return "emailRequired";
  return emailInput.safeParse(value).success ? null : "emailInvalid";
}

export function passwordFieldErrors(password: unknown, confirmation: unknown): AccountFieldErrors | null {
  if (!password) return { password: "passwordRequired" };
  const problem = passwordCreationError(password, confirmation);
  if (!problem) return null;
  if (problem === "passwordMismatch") {
    return { confirmPassword: confirmation ? problem : "confirmationRequired" };
  }
  return { password: problem };
}
