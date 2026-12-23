import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { environments } from "../config.ts";
import { AppStack } from "../src/app-stack.ts";
import { account, dummyIds, fakeWebDist, newApp, region, resourcesOf, zoneName } from "./helpers.ts";

function synth(name: "test" | "prod") {
  const app = newApp();
  const stack = new AppStack(app, `VocabApp-${name}`, {
    env: { account, region },
    environmentName: name,
    environment: environments[name],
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
interface Fn {
  Properties: { Timeout?: number; Environment?: { Variables?: Record<string, unknown> }; Role?: unknown };
}

const PATH = "/trajectories/{id}/words/{wordId}/translation";

function routesOf(template: Template): Route[] {
  return Object.values(resourcesOf(template, "AWS::ApiGatewayV2::Route")) as unknown as Route[];
}

/** The logical id of the template parameter that resolves the SSM parameter `name`. */
function parameterId(template: Template, name: string): string | undefined {
  const params = (template.toJSON() as { Parameters?: Record<string, { Default?: string }> }).Parameters ?? {};
  return Object.keys(params).find((key) => params[key]?.Default === name);
}

function translationFunction(template: Template): { id: string; fn: Fn } | undefined {
  const route = routesOf(template).find((r) => r.Properties.RouteKey === `GET ${PATH}`);
  const integrations = resourcesOf(template, "AWS::ApiGatewayV2::Integration");
  const target = JSON.stringify(route?.Properties.Target ?? "");
  const integrationId = Object.keys(integrations).find((id) => target.includes(id));
  if (!integrationId) return undefined;
  const uri = JSON.stringify(integrations[integrationId]?.Properties);
  const functions = resourcesOf(template, "AWS::Lambda::Function") as unknown as Record<string, Fn>;
  const id = Object.keys(functions).find((key) => uri.includes(key));
  const fn = id ? functions[id] : undefined;
  return id && fn ? { id, fn } : undefined;
}

describe("translation routes", () => {
  it("Scenario: Translation routes require the authorizer", () => {
    const template = synth("test");
    const authorizers = Object.keys(resourcesOf(template, "AWS::ApiGatewayV2::Authorizer"));
    expect(authorizers).toHaveLength(1);
    const routes = routesOf(template);
    for (const method of ["GET", "POST"]) {
      const found = routes.filter((route) => route.Properties.RouteKey === `${method} ${PATH}`);
      expect(found, method).toHaveLength(1);
      expect(found[0]?.Properties.AuthorizationType, method).toBe("JWT");
      expect(JSON.stringify(found[0]?.Properties.AuthorizerId), method).toContain(authorizers[0]);
    }
  });

  describe.each(["test", "prod"] as const)("VocabApp-%s", (name) => {
    it(`Scenario: Lambda may invoke only the configured model (${name})`, () => {
      const template = synth(name);
      const found = translationFunction(template);
      expect(found).toBeDefined();
      const paramId = parameterId(template, `/vocab/base/${name}/translation-model-arn`);
      expect(paramId).toBeDefined();
      const role = (found?.fn.Properties.Role as { "Fn::GetAtt": string[] })["Fn::GetAtt"][0] ?? "?";
      const policies = Object.values(resourcesOf(template, "AWS::IAM::Policy")).filter((p) =>
        JSON.stringify((p.Properties as { Roles: unknown }).Roles).includes(role),
      );
      const statements = policies.flatMap(
        (p) =>
          (p.Properties as { PolicyDocument: { Statement: { Action: unknown; Resource: unknown }[] } }).PolicyDocument
            .Statement,
      );
      const bedrock = statements.filter((s) =>
        ([] as string[]).concat(s.Action as string | string[]).some((a) => a.startsWith("bedrock:")),
      );
      expect(bedrock.length).toBeGreaterThan(0);
      for (const s of bedrock) {
        expect(s.Action).toEqual("bedrock:InvokeModel");
        expect(s.Resource).toEqual({ Ref: paramId });
      }
    });
  });

  it("Scenario: API Lambda outlasts the model timeout", () => {
    const template = synth("test");
    const found = translationFunction(template);
    expect(found).toBeDefined();
    const timeout = found?.fn.Properties.Timeout ?? 0;
    expect(timeout).toBeGreaterThan(20);
    expect(timeout).toBeLessThanOrEqual(30);
    const paramId = parameterId(template, "/vocab/base/test/translation-model-arn");
    expect(paramId).toBeDefined();
    expect(found?.fn.Properties.Environment?.Variables?.["TRANSLATION_MODEL_ARN"]).toEqual({ Ref: paramId });
    const routes = routesOf(template);
    const get = routes.find((r) => r.Properties.RouteKey === `GET ${PATH}`);
    const post = routes.find((r) => r.Properties.RouteKey === `POST ${PATH}`);
    expect(post).toBeDefined();
    expect(JSON.stringify(post?.Properties.Target)).toEqual(JSON.stringify(get?.Properties.Target));
  });
});
