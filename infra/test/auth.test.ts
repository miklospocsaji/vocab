import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { environments, type EnvironmentName } from "../config.ts";
import { AppStack } from "../src/app-stack.ts";
import { account, dummyIds, fakeWebDist, newApp, region, resourcesOf, zoneName } from "./helpers.ts";

const webDist = fakeWebDist();

function synthApp(name: EnvironmentName) {
  const app = newApp();
  const stack = new AppStack(app, `VocabApp-${name}`, {
    env: { account, region },
    environmentName: name,
    environment: environments[name],
    zoneName,
    cloudFrontCertificateArn: dummyIds.cloudFrontCertificateArn,
    commit: "0123456789abcdef",
    webDist,
  });
  app.synth();
  return Template.fromStack(stack);
}

const templates = { test: synthApp("test"), prod: synthApp("prod") };

describe("auth", () => {
  it("Scenario: Test and prod stacks each define their own user pool", () => {
    for (const name of ["test", "prod"] as const) {
      const other = name === "test" ? "prod" : "test";
      expect(Object.keys(resourcesOf(templates[name], "AWS::Cognito::UserPool"))).toHaveLength(1);
      expect(JSON.stringify(templates[name].toJSON())).not.toContain(`vocab-${other}`);
    }
  });

  it("Scenario: Self sign-up is disabled", () => {
    for (const name of ["test", "prod"] as const) {
      templates[name].hasResourceProperties("AWS::Cognito::UserPool", {
        AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
        UsernameAttributes: ["email"],
      });
    }
  });

  it("Scenario: Prod pool is retained and protected", () => {
    templates.prod.hasResource("AWS::Cognito::UserPool", {
      DeletionPolicy: "Retain",
      Properties: Match.objectLike({ DeletionProtection: "ACTIVE" }),
    });
  });

  it("Scenario: Test pool is destroyed with its stack", () => {
    templates.test.hasResource("AWS::Cognito::UserPool", { DeletionPolicy: "Delete" });
    const pool = Object.values(resourcesOf(templates.test, "AWS::Cognito::UserPool"))[0];
    expect(pool?.Properties?.["DeletionProtection"]).not.toBe("ACTIVE");
  });

  it("Scenario: App client is public and code-flow only", () => {
    for (const name of ["test", "prod"] as const) {
      const clients = Object.values(resourcesOf(templates[name], "AWS::Cognito::UserPoolClient"));
      expect(clients).toHaveLength(1);
      const props = clients[0]?.Properties ?? {};
      expect(props["GenerateSecret"] ?? false).toBe(false);
      expect(props["AllowedOAuthFlows"]).toEqual(["code"]);
      expect(props["AllowedOAuthScopes"]).toEqual(expect.arrayContaining(["openid", "email"]));
    }
  });

  it("Scenario: Cognito domain prefix names the environment", () => {
    for (const name of ["test", "prod"] as const) {
      templates[name].resourceCountIs("AWS::Cognito::UserPoolDomain", 1);
      templates[name].hasResourceProperties("AWS::Cognito::UserPoolDomain", { Domain: `vocab-${name}` });
    }
  });

  it("Scenario: Callback and sign-out URLs are the environment's origin only", () => {
    for (const name of ["test", "prod"] as const) {
      templates[name].hasResourceProperties("AWS::Cognito::UserPoolClient", {
        CallbackURLs: [`https://${environments[name].web}`],
        LogoutURLs: [`https://${environments[name].web}`],
      });
    }
  });
});
