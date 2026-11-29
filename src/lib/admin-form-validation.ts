import type { z } from "zod";

export type AdminFieldError = "required" | "invalid" | "tooShort" | "tooLong" | "numberInvalid" | "numberRange" | "numberStep" | "selectionRequired" | "slugInvalid" | "slugDuplicate" | "galleryLimit" | "galleryOwnership" | "galleryColor" | "parentInvalid" | "stale" | "optionDuplicate" | "combinationDuplicate" | "configurationLimit" | "nativeDisabled";
export type AdminFormResult = { error: "validation" | "saveFailed" | "notFound" | "mediaRetired" | "slugInvalid" | "slugDuplicate"; fieldErrors?: Record<string, AdminFieldError> } | void;
export type AdminDeleteResult = { error: "categoryProducts" | "categoryChildren" | "orderHistory" | "referenced" | "deleteFailed" | "notFound" | "forbidden" } | void;

export function validationResult(error: z.ZodError): AdminFormResult {
  const fieldErrors: Record<string, AdminFieldError> = {};
  for (const issue of error.issues) {
    const field = issue.path[0] === "configuration" ? issue.path.join(".") : String(issue.path[0] ?? "form");
    if (!fieldErrors[field]) {
      const required = issue.code === "invalid_type" && issue.input === undefined ||
        issue.code === "too_small" && issue.origin === "string" && issue.minimum === 1 ||
        issue.code === "custom" && issue.message === "required";
      const reason = issue.code === "custom" && ["optionDuplicate", "combinationDuplicate", "configurationLimit"].includes(issue.message ?? "") ? issue.message as AdminFieldError : null;
      fieldErrors[field] = reason ?? (required ? "required" :
        issue.code === "too_small" && issue.origin === "string" ? "tooShort" :
        issue.code === "too_big" && issue.origin === "string" ? "tooLong" :
        (issue.code === "too_small" || issue.code === "too_big") && issue.origin === "number" ? "numberRange" : "invalid");
    }
  }
  return { error: "validation", fieldErrors };
}

// Never let malformed JSON escape Zod as an unstructured SyntaxError.
export function boundedJson(value: unknown, maxLength = 50000): unknown {
  if (typeof value !== "string") return value;
  if (value.length > maxLength) return null;
  try { return JSON.parse(value); } catch { return null; }
}

export class AdminInputError extends Error {
  constructor(public field: string, public reason: AdminFieldError) { super("ADMIN_INPUT_INVALID"); }
}
export function isUniqueFieldError(error: unknown, field: string) {
  if (!error || typeof error !== "object" || !("code" in error) || error.code !== "P2002") return false;
  const target = "meta" in error ? (error.meta as { target?: unknown } | undefined)?.target : undefined;
  return Array.isArray(target) ? target.includes(field) : typeof target === "string" && target.toLowerCase().includes(field.toLowerCase());
}
