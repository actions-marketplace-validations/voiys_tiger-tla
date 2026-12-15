/**
 * A failure as a reader reads it: plain words for what happened, and the technical detail kept apart (for
 * the console, or a closed "Details for a bug report" disclosure: never visible by default). One place
 * decides the words, so a blocked chunk, an offline navigation and a failed fetch all say the same.
 *
 *   describeFailure(failure.cause)   // { kind: "load", words: "Its code did not arrive. Check your connection…", detail: "Failed to fetch dynamically imported module: …" }
 */
import { Cause } from "effect";

export interface DescribedFailure {
  /** `load`: the network or a file did not arrive; `defect`: the page's own code failed. */
  readonly kind: "load" | "defect";
  /** What a reader is told. Never a file, a URL or an error class. */
  readonly words: string;
  /** The error's own message, for the console and a closed bug-report disclosure. */
  readonly detail: string;
}

/** The messages browsers give a script or a fetch that did not arrive (Chromium, Firefox, Safari). */
const LOAD_FAILURE = /dynamically imported module|importing a module script failed|error loading dynamically imported module|failed to fetch|networkerror|load failed|net::err_/i;

export const LOAD_WORDS = "Its code did not arrive. Check your connection, then reload.";
export const DEFECT_WORDS = "Something went wrong in it. Reload to start it again; if it happens again, the details below help a bug report.";

/** The summary of the closed disclosure that holds a failure's detail. */
export const BUG_REPORT_SUMMARY = "Details for a bug report";

const messageOf = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
};

/** Plain words for a failure: a Cause (a child's or a Command's), or the error itself. */
export const describeFailure = (failure: unknown): DescribedFailure => {
  const error = Cause.isCause(failure) ? Cause.squash(failure) : failure;
  const detail = messageOf(error);
  return LOAD_FAILURE.test(detail) ? { kind: "load", words: LOAD_WORDS, detail } : { kind: "defect", words: DEFECT_WORDS, detail };
};
