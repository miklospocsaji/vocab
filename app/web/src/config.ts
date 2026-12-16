import { WebConfig } from "@vocab/contracts";

/** Loads the run-time settings the deployment wrote to `/config.json`. */
export async function loadConfig(fetchFn: typeof fetch = fetch): Promise<WebConfig> {
  let response: Response;
  try {
    response = await fetchFn("/config.json", { cache: "no-store" });
  } catch {
    // Some fetch implementations only take absolute URLs.
    response = await fetchFn(new URL("/config.json", window.location.href).href, { cache: "no-store" });
  }
  if (!response.ok) throw new Error(`GET /config.json failed with status ${String(response.status)}`);
  return WebConfig.parse(await response.json());
}
