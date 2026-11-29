export function constraintError(control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) {
  const validity = control.validity;
  if (!control.willValidate || validity.valid) return null;
  if (validity.badInput) return "numberInvalid";
  if (validity.valueMissing) return control instanceof HTMLSelectElement ? "selectionRequired" : "required";
  if (validity.tooShort) return "tooShort";
  if (validity.tooLong) return "tooLong";
  if (validity.rangeUnderflow || validity.rangeOverflow) return "numberRange";
  if (validity.stepMismatch) return "numberStep";
  return "invalid";
}
