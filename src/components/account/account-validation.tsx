"use client";

import { createContext, useContext, useEffect, useRef, useState, type FormEvent } from "react";
import { constraintError } from "@/lib/form-constraints";
import { emailFieldError, identifier, passwordFieldErrors, profileInput, type AccountFieldErrors } from "@/lib/customer/form-validation";

export const AccountValidation = createContext<AccountFieldErrors>({});
export const useAccountFieldError = (name: string) => useContext(AccountValidation)[name];

export function useAccountValidation(pending: boolean) {
  const [errors, setErrors] = useState<AccountFieldErrors>({});
  const focus = useRef<HTMLInputElement | null>(null);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!pending && focus.current) {
      focus.current.focus();
      focus.current = null;
    }
  }, [pending, errors]);

  function show(fields: AccountFieldErrors) {
    focus.current = Array.from(form.current?.elements ?? []).find(
      (control): control is HTMLInputElement => control instanceof HTMLInputElement && control.type !== "hidden" && Boolean(fields[control.name]),
    ) ?? null;
    setErrors(fields);
  }

  function validate(data: FormData, createPassword = false) {
    const fields: AccountFieldErrors = {};
    for (const control of Array.from(form.current?.elements ?? [])) {
      if (!(control instanceof HTMLInputElement) || !control.willValidate || !control.name) continue;
      const name = control.name;
      if (name === "email") {
        const error = emailFieldError(data.get(name));
        if (error) fields[name] = error;
      } else if (name === "phone" && !profileInput.shape.phone.safeParse(data.get(name)).success) {
        fields[name] = "phoneInvalid";
      } else if (name === "number" && control.value && !identifier.safeParse(control.value).success) {
        fields[name] = "orderNumberInvalid";
      } else {
        const error = constraintError(control);
        if (error === "required" || error === "tooShort" || error === "tooLong" || error === "invalid") {
          fields[name] = error === "required" && (name === "password" || name === "currentPassword") ? "passwordRequired" : error;
        }
      }
    }
    if (createPassword) Object.assign(fields, passwordFieldErrors(data.get("password"), data.get("confirmPassword")));
    show(fields);
    return Object.keys(fields).length === 0;
  }

  function clear(event: FormEvent<HTMLFormElement>) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    setErrors((current) => {
      if (!current[target.name] && !(target.name === "password" && current.confirmPassword === "passwordMismatch")) return current;
      const next = { ...current };
      delete next[target.name];
      if (target.name === "password" && next.confirmPassword === "passwordMismatch") delete next.confirmPassword;
      return next;
    });
  }

  return { form, errors, validate, show, clear };
}
