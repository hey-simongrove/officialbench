import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatMs(ms: number): string {
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(2)}s`;
  }
  return `${Math.round(ms)}ms`;
}

export function formatRmb(price: number): string {
  return `¥${price.toFixed(2)}`;
}

export function formatPercent(value: number, digits = 2): string {
  return `${value.toFixed(digits)}%`;
}

export function getStationGlyphId(slug: string): string {
  switch (slug) {
    case "dmxapi":
      return "p-dmxapi";
    case "foxcode-api":
      return "p-foxcode";
    case "openrouter":
      return "p-openrouter";
    case "aihubmix":
      return "p-aihubmix";
    case "poloapi":
      return "p-poloapi";
    case "packyapi":
      return "p-packyapi";
    case "vectrarelay":
      return "p-vectra";
    case "deeproute":
      return "p-deeproute";
    case "nebulaproxy":
      return "p-nebula";
    default:
      return "p-silicon";
  }
}

export function getModelGlyphId(modelId: string): string {
  switch (modelId) {
    case "claude-opus-5-5":
      return "m-opus";
    case "claude-fable-5-2":
      return "m-fable";
    case "gpt-6-2-sol":
      return "m-sol";
    case "gpt-6-2-astra":
    case "gpt-6-3-astra":
      return "m-astra";
    case "gemini-4-neon":
    default:
      return "m-neon";
  }
}
