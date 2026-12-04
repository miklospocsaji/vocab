import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Template } from "aws-cdk-lib/assertions";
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
  const assembly = app.synth();
  return { template: Template.fromStack(stack), assembly: assembly.directory };
}

const { template, assembly } = synthApp("test");

type Route = { Properties: { RouteKey: string; AuthorizationType?: string; AuthorizerId?: unknown } };

function routes(): Route[] {
  return Object.values(resourcesOf(template, "AWS::ApiGatewayV2::Route")) as unknown as Route[];
}

describe("api auth", () => {
  it("Scenario: Every route but health has the JWT authorizer", () => {
    const entries = Object.entries(resourcesOf(template, "AWS::ApiGatewayV2::Authorizer"));
    expect(entries).toHaveLength(1);
    const [authorizerId, authorizer] = entries[0] as [string, { Properties: Record<string, unknown> }];
    expect(authorizer.Properties["AuthorizerType"]).toBe("JWT");
    const config = authorizer.Properties["JwtConfiguration"] as { Issuer: unknown; Audience: unknown[] };
    const pools = Object.keys(resourcesOf(template, "AWS::Cognito::UserPool"));
    const clients = Object.keys(resourcesOf(template, "AWS::Cognito::UserPoolClient"));
    expect(pools).toHaveLength(1);
    expect(clients).toHaveLength(1);
    expect(JSON.stringify(config.Issuer)).toContain(pools[0]);
    expect(config.Audience).toHaveLength(1);
    expect(JSON.stringify(config.Audience)).toContain(clients[0]);

    const others = routes().filter((route) => route.Properties.RouteKey !== "GET /health");
    expect(others.map((route) => route.Properties.RouteKey)).toContain("GET /me");
    for (const route of others) {
      expect(route.Properties.AuthorizationType).toBe("JWT");
      expect(JSON.stringify(route.Properties.AuthorizerId)).toContain(authorizerId);
    }
  });

  it("Scenario: Health stays public", () => {
    const health = routes().filter((route) => route.Properties.RouteKey === "GET /health");
    expect(health).toHaveLength(1);
    // Public by an explicit opt-out of the API's default JWT authorizer, which protects /me.
    expect(Object.keys(resourcesOf(template, "AWS::ApiGatewayV2::Authorizer"))).toHaveLength(1);
    expect(routes().map((route) => route.Properties.RouteKey)).toContain("GET /me");
    expect(health[0]?.Properties.AuthorizationType).toBe("NONE");
    expect(health[0]?.Properties.AuthorizerId).toBeUndefined();
  });

  it("Scenario: Deployment writes config.json with the pool's settings", () => {
    const deployments = Object.values(resourcesOf(template, "Custom::CDKBucketDeployment"));
    expect(deployments).toHaveLength(1);
    const properties = deployments[0]?.Properties as Record<string, unknown>;
    const markers = Object.assign({}, ...(properties["SourceMarkers"] as object[])) as Record<string, unknown>;
    const [pool] = Object.keys(resourcesOf(template, "AWS::Cognito::UserPool"));
    const [client] = Object.keys(resourcesOf(template, "AWS::Cognito::UserPoolClient"));
    const [domain] = Object.keys(resourcesOf(template, "AWS::Cognito::UserPoolDomain"));

    // The file as it is uploaded. The deployment replaces each marker with a JSON string.
    const files = readdirSync(assembly)
      .map((asset) => join(assembly, asset, "config.json"))
      .filter((file) => existsSync(file));
    expect(files).toHaveLength(1);
    const text = readFileSync(files[0] ?? "", "utf8").replaceAll(/<<marker:[^>]*>>/g, (marker) => `"${marker}"`);
    const config = Object.entries(JSON.parse(text) as Record<string, string>);

    // Exactly the keys of app/contracts' WebConfig, which infra cannot import.
    expect(Object.fromEntries(config.map(([key, marker]) => [key, markers[marker]]))).toEqual({
      issuerUrl: { "Fn::Join": ["", ['"', { "Fn::GetAtt": [pool, "ProviderURL"] }, '"']] },
      clientId: { "Fn::Join": ["", ['"', { Ref: client }, '"']] },
      cognitoDomain: { "Fn::Join": ["", ['"', { Ref: domain }, `.auth.${region}.amazoncognito.com"`]] },
    });
  });
});
