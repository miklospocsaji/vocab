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
  Properties: { RouteKey: string; AuthorizationType?: string; AuthorizerId?: unknown };
}

const KEYS = [
  "GET /trajectories/{id}",
  "GET /trajectories/{id}/words",
  "GET /trajectories/{id}/words/{wordId}/lookups",
];

describe("browse routes", () => {
  it("Scenario: Browse routes require the authorizer", () => {
    const template = synth();
    const authorizers = Object.keys(resourcesOf(template, "AWS::ApiGatewayV2::Authorizer"));
    expect(authorizers).toHaveLength(1);
    const routes = Object.values(resourcesOf(template, "AWS::ApiGatewayV2::Route")) as unknown as Route[];
    for (const key of KEYS) {
      const found = routes.filter((route) => route.Properties.RouteKey === key);
      expect(found, key).toHaveLength(1);
      expect(found[0]?.Properties.AuthorizationType, key).toBe("JWT");
      expect(JSON.stringify(found[0]?.Properties.AuthorizerId), key).toContain(authorizers[0]);
    }
  });
});
