import { z } from "zod";

/**
 * The body of `GET /me` (change add-sign-in-with-cognito): the caller as an app user.
 * `userId` is the app's own generated UUID (`app.users.id`), never the token's `sub`;
 * `email` is the address the pool's userInfo endpoint answered for the caller.
 */
export const MeResponse = z.strictObject({
  userId: z.uuid(),
  email: z.email(),
});
export type MeResponse = z.infer<typeof MeResponse>;

/**
 * The web app's run-time settings, served as `/config.json` from the web bucket and written
 * there at deploy time by the app stack's bucket deployment (change add-sign-in-with-cognito).
 * - `issuerUrl`: the pool's OIDC issuer, `https://cognito-idp.<region>.amazonaws.com/<poolId>`
 * - `clientId`: the public app client's id
 * - `cognitoDomain`: the managed login host name, without scheme,
 *   such as `vocab-test.auth.eu-central-1.amazoncognito.com`
 * Unknown keys are stripped, so the deployment may add settings before the web app reads them.
 */
export const WebConfig = z.object({
  issuerUrl: z.url(),
  clientId: z.string().min(1),
  cognitoDomain: z.string().min(1),
});
export type WebConfig = z.infer<typeof WebConfig>;
