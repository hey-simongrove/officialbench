import { cache } from "react";

// Only for public, locale-independent reads. Share in-flight work across page
// requests, then keep one consistent result throughout each React render.
export function cachePublicRead<T>(read: () => Promise<T>) {
  let entry: { value: Promise<T>; expires: number } | undefined;
  return cache(() => {
    if (!entry || entry.expires <= Date.now()) {
      entry = { value: read(), expires: Date.now() + 15_000 };
    }
    return entry.value;
  });
}
