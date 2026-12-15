/**
 * The browser's Web Storage for a `KeyValueStore` Layer, built where storage may be missing (the server; a browser
 * that blocks it): a Storage whose every call fails, so the Layer builds anywhere and each read or write fails
 * on its own, where the Command that asked for it logs it.
 */

const missing = (name: string): Error => new Error(`no ${name} here`);

const noStorage = (name: string): Storage => ({
  length: 0,
  clear: () => {
    throw missing(name);
  },
  getItem: () => {
    throw missing(name);
  },
  key: () => null,
  removeItem: () => {
    throw missing(name);
  },
  setItem: () => {
    throw missing(name);
  },
});

/** `pick` reads `localStorage` or `sessionStorage` (reading either throws where storage is blocked). */
export const storageOrNone = (name: "localStorage" | "sessionStorage", pick: () => Storage | undefined): Storage => {
  try {
    return pick() ?? noStorage(name);
  } catch {
    return noStorage(name);
  }
};
