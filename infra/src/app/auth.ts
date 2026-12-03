import { RemovalPolicy, Stack } from "aws-cdk-lib";
import {
  AccountRecovery,
  CfnManagedLoginBranding,
  FeaturePlan,
  ManagedLoginVersion,
  OAuthScope,
  UserPool,
  UserPoolClient,
  UserPoolClientIdentityProvider,
} from "aws-cdk-lib/aws-cognito";
import { Construct } from "constructs";
import type { EnvironmentName } from "../../config.ts";

// The environment's own admin-only user pool, its Cognito domain and the public app client.

export interface AuthProps {
  readonly environmentName: EnvironmentName;
  /** The web origin, e.g. https://vocab.logtion.app: the only callback and sign-out URL. */
  readonly webOrigin: string;
  readonly retain: boolean;
}

export class Auth extends Construct {
  readonly userPool: UserPool;
  readonly client: UserPoolClient;
  readonly issuerUrl: string;
  readonly clientId: string;
  readonly cognitoDomain: string;
  readonly userInfoUrl: string;

  constructor(scope: Construct, id: string, props: AuthProps) {
    super(scope, id);

    this.userPool = new UserPool(this, "Pool", {
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      autoVerify: { email: true },
      accountRecovery: AccountRecovery.EMAIL_ONLY,
      featurePlan: FeaturePlan.ESSENTIALS,
      removalPolicy: props.retain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      deletionProtection: props.retain,
    });

    const domain = this.userPool.addDomain("Domain", {
      cognitoDomain: { domainPrefix: `vocab-${props.environmentName}` },
      managedLoginVersion: ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });

    this.client = this.userPool.addClient("Client", {
      generateSecret: false,
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [OAuthScope.OPENID, OAuthScope.EMAIL],
        callbackUrls: [props.webOrigin],
        logoutUrls: [props.webOrigin],
      },
      supportedIdentityProviders: [UserPoolClientIdentityProvider.COGNITO],
      preventUserExistenceErrors: true,
    });

    const branding = new CfnManagedLoginBranding(this, "Branding", {
      userPoolId: this.userPool.userPoolId,
      clientId: this.client.userPoolClientId,
      useCognitoProvidedValues: true,
    });
    branding.node.addDependency(domain);

    this.issuerUrl = this.userPool.userPoolProviderUrl;
    this.clientId = this.client.userPoolClientId;
    this.cognitoDomain = `${domain.domainName}.auth.${Stack.of(this).region}.amazoncognito.com`;
    this.userInfoUrl = `https://${this.cognitoDomain}/oauth2/userInfo`;
  }
}
