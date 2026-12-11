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

describe("trajectory routes", () => {
  it("Scenario: Trajectory routes require the authorizer", () => {
    const template = synth();
    const authorizers = Object.keys(resourcesOf(template, "AWS::ApiGatewayV2::Authorizer"));
    expect(authorizers).toHaveLength(1);
    const routes = Object.values(resourcesOf(template, "AWS::ApiGatewayV2::Route")) as unknown as {
      Properties: { RouteKey: string; AuthorizationType?: string; AuthorizerId?: unknown };
    }[];
    for (const key of ["GET /trajectories", "POST /trajectories", "PATCH /trajectories/{id}", "DELETE /trajectories/{id}"]) {
      const found = routes.filter((route) => route.Properties.RouteKey === key);
      expect(found, key).toHaveLength(1);
      expect(found[0]?.Properties.AuthorizationType, key).toBe("JWT");
      expect(JSON.stringify(found[0]?.Properties.AuthorizerId), key).toContain(authorizers[0]);
    }
  });
});
