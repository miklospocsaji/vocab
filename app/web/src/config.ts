import { WebConfig } from "@vocab/contracts";

/** Loads the run-time settings the deployment wrote to `/config.json`. */
export async function loadConfig(fetchFn: typeof fetch = fetch): Promise<WebConfig> {
  const response = await fetchFn("/config.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`GET /config.json failed with status ${String(response.status)}`);
  return WebConfig.parse(await response.json());
}
