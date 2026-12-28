import type { ReactNode } from "react";
import type { HealthState } from "./api.ts";

export type Health = { database: HealthState; commit?: string };

/** Asks `GET /health` once, and is "checking" until it has answered. */
export function useHealth(): Health {
  throw new Error("not implemented");
}

/** The line "API: <health>", for the sign-in page and the "Account" menu. */
export function HealthLine(_props: { health: Health }): ReactNode {
  throw new Error("not implemented");
}
