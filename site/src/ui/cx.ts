/** Joins class names, dropping empty parts. */
export const cx = (...parts: ReadonlyArray<string | false | null | undefined>): string =>
  parts.filter((part): part is string => typeof part === "string" && part !== "").join(" ");
