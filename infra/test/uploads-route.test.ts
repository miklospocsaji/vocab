import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { environments } from "../config.ts";
import { AppStack } from "../src/app-stack.ts";
import { account, dummyIds, fakeWebDist, newApp, region, resourcesOf, zoneName } from "./helpers.ts";

function synth() {
  const app = newApp();
  const stack = new AppStack(app, "VocabApp-test", {
    env: { account, region },
    environmentName: "test",
    environment: environments["test"],
    zoneName,
    cloudFrontCertificateArn: dummyIds.cloudFrontCertificateArn,
    commit: "0123456789abcdef",
    webDist: fakeWebDist(),
  });
  app.synth();
  return Template.fromStack(stack);
}

interface Route {
  Properties: { RouteKey: string; AuthorizationType?: string; AuthorizerId?: unknown; Target?: unknown };
}

const KEY = "POST /trajectories/{id}/uploads";

describe("upload route", () => {
  it("Scenario: Upload route requires the authorizer", () => {
    const template = synth();
    const authorizers = Object.keys(resourcesOf(template, "AWS::ApiGatewayV2::Authorizer"));
    expect(authorizers).toHaveLength(1);
    const routes = Object.values(resourcesOf(template, "AWS::ApiGatewayV2::Route")) as unknown as Route[];
    const found = routes.filter((route) => route.Properties.RouteKey === KEY);
    expect(found).toHaveLength(1);
    expect(found[0]?.Properties.AuthorizationType).toBe("JWT");
    expect(JSON.stringify(found[0]?.Properties.AuthorizerId)).toContain(authorizers[0]);
  });

  it("Scenario: Upload Lambda outlasts a paused database", () => {
    const template = synth();
    const routes = Object.values(resourcesOf(template, "AWS::ApiGatewayV2::Route")) as unknown as Route[];
    const route = routes.find((r) => r.Properties.RouteKey === KEY);
    expect(route).toBeDefined();
    const integrations = resourcesOf(template, "AWS::ApiGatewayV2::Integration") as unknown as Record<
      string,
      { Properties: { IntegrationUri?: unknown } }
    >;
    const target = JSON.stringify(route?.Properties.Target);
    const integrationId = Object.keys(integrations).find((id) => target.includes(id));
    expect(integrationId).toBeDefined();
    const uri = JSON.stringify(integrations[integrationId as string]?.Properties.IntegrationUri);
    const functions = resourcesOf(template, "AWS::Lambda::Function") as unknown as Record<
      string,
      { Properties: { Timeout?: number } }
    >;
    const fnId = Object.keys(functions).find((id) => uri.includes(`"${id}"`));
    expect(fnId).toBeDefined();
    expect(functions[fnId as string]?.Properties.Timeout).toBe(30);
  });
});
