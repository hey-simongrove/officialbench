export const GUANGZHOU = "cn-guangzhou";
export const NEW_YORK = "us-new-york";
export const PROBE_REGIONS = [GUANGZHOU, NEW_YORK] as const;
export type ProbeRegion = (typeof PROBE_REGIONS)[number];

export function isProbeRegion(value: unknown): value is ProbeRegion {
  return PROBE_REGIONS.some((region) => region === value);
}
