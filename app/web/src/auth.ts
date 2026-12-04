import type { WebConfig } from "@vocab/contracts";
import { UserManager, WebStorageStateStore, type UserManagerSettings } from "oidc-client-ts";

export type AuthClient = Pick<
  UserManager,
  | "getUser"
  | "signinRedirect"
  | "signinCallback"
  | "signinSilent"
  | "signoutRedirect"
  | "removeUser"
  | "events"
>;
export type CreateAuthClient = (settings: UserManagerSettings) => AuthClient;

export const createAuthClient: CreateAuthClient = (settings) => new UserManager(settings);

export function authSettings(config: WebConfig, origin: string): UserManagerSettings {
  return {
    authority: config.issuerUrl,
    client_id: config.clientId,
    redirect_uri: origin,
    post_logout_redirect_uri: origin,
    response_type: "code",
    scope: "openid email",
    automaticSilentRenew: true,
    userStore: new WebStorageStateStore({ store: localStorage }),
    // Cognito's discovery document has no end-session endpoint.
    metadataSeed: { end_session_endpoint: `https://${config.cognitoDomain}/logout` },
  };
}

export async function signOut(
  client: AuthClient,
  config: WebConfig,
  origin: string,
): Promise<void> {
  // Cognito's /logout needs client_id, which oidc-client-ts leaves out when it sends an id_token_hint.
  await client.signoutRedirect({ extraQueryParams: { client_id: config.clientId, logout_uri: origin } });
}
