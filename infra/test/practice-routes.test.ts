import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { environments, type EnvironmentName } from "../config.ts";
import { AppStack } from "../src/app-stack.ts";
import { account, dummyIds, fakeWebDist, newApp, region, resourcesOf, zoneName } from "./helpers.ts";

type Properties = Record<string, unknown>;
interface Statement {
  readonly Effect: string;
  readonly Action: string | string[];
  readonly Resource: unknown;
}

const names = ["test", "prod"] as const;

const practiceRoutes = [
  "GET /trajectories/{id}/practice-sets",
  "POST /trajectories/{id}/practice-sets",
  "DELETE /trajectories/{id}/practice-sets/{setId}",
  "POST /trajectories/{id}/practice-sets/{setId}/sessions",
  "GET /trajectories/{id}/practice-sessions/{sessionId}",
  "POST /trajectories/{id}/practice-sessions/{sessionId}/answers",
  "POST /trajectories/{id}/practice-sessions/{sessionId}/end",
];

/** The resource types of both app stacks before practice was added. */
const sharedTypesBefore = [
  "AWS::ApiGatewayV2::Api",
  "AWS::ApiGatewayV2::ApiMapping",
  "AWS::ApiGatewayV2::Authorizer",
  "AWS::ApiGatewayV2::DomainName",
  "AWS::ApiGatewayV2::Integration",
  "AWS::ApiGatewayV2::Route",
  "AWS::ApiGatewayV2::Stage",
  "AWS::CloudFront::Distribution",
  "AWS::CloudFront::OriginAccessControl",
  "AWS::Cognito::ManagedLoginBranding",
  "AWS::Cognito::UserPool",
  "AWS::Cognito::UserPoolClient",
  "AWS::Cognito::UserPoolDomain",
  "AWS::IAM::Policy",
  "AWS::IAM::Role",
  "AWS::Lambda::EventSourceMapping",
  "AWS::Lambda::Function",
  "AWS::Lambda::LayerVersion",
  "AWS::Lambda::Permission",
  "AWS::Logs::LogGroup",
  "AWS::Route53::RecordSet",
  "AWS::S3::Bucket",
  "AWS::S3::BucketPolicy",
  "AWS::SQS::Queue",
  "Custom::CDKBucketDeployment",
  "Custom::Migrations",
];
const typesBefore: Record<EnvironmentName, string[]> = {
  // `test` empties its bucket when the stack is destroyed.
  test: [...sharedTypesBefore, "Custom::S3AutoDeleteObjects"],
  prod: sharedTypesBefore,
};

const templates = new Map<EnvironmentName, Template>();

/** The environment's app stack, synthesised once, by the first test that needs it. */
function templateOf(name: EnvironmentName): Template {
  const known = templates.get(name);
  if (known) return known;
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
  const template = Template.fromStack(stack);
  templates.set(name, template);
  return template;
}

function routesFor(template: Template, key: string): Properties[] {
  return Object.values(resourcesOf(template, "AWS::ApiGatewayV2::Route"))
    .map((route) => route.Properties ?? {})
    .filter((route) => route["RouteKey"] === key);
}

/** The logical id of the one resource of `type` that `value` names. */
function onlyIdIn(template: Template, type: string, value: unknown): string {
  const text = JSON.stringify(value ?? null);
  const ids = Object.keys(resourcesOf(template, type)).filter((id) => text.includes(`"${id}"`));
  expect(ids, `one ${type} in ${text}`).toHaveLength(1);
  return ids[0] ?? "";
}

/** The logical id of the function behind the one route `key`. */
function functionBehind(template: Template, key: string): string {
  const routes = routesFor(template, key);
  expect(routes, key).toHaveLength(1);
  const integrationId = onlyIdIn(template, "AWS::ApiGatewayV2::Integration", routes[0]?.["Target"]);
  const integration = resourcesOf(template, "AWS::ApiGatewayV2::Integration")[integrationId];
  return onlyIdIn(template, "AWS::Lambda::Function", integration?.Properties?.["IntegrationUri"]);
}

/** Every statement of the policies on the role `id`, attached or inline. */
function statementsOf(template: Template, id: string): Statement[] {
  const attached = Object.values(resourcesOf(template, "AWS::IAM::Policy"))
    .map((policy) => policy.Properties as { PolicyDocument: { Statement: Statement[] }; Roles: { Ref?: string }[] })
    .filter((policy) => policy.Roles.some((role) => role.Ref === id));
  const inline = (resourcesOf(template, "AWS::IAM::Role")[id]?.Properties?.["Policies"] ?? []) as {
    PolicyDocument: { Statement: Statement[] };
  }[];
  return [...attached, ...inline].flatMap((policy) => policy.PolicyDocument.Statement);
}

/** The name of the SSM parameter whose value `value` refers to. */
function ssmParameterIn(template: Template, value: unknown): string | undefined {
  const { Parameters } = template.toJSON() as { Parameters?: Record<string, { Type: string; Default?: string }> };
  const parameter = Parameters?.[(value as { Ref?: string } | undefined)?.Ref ?? ""];
  return parameter?.Type === "AWS::SSM::Parameter::Value<String>" ? parameter.Default : undefined;
}

describe.each(names)("practice routes in VocabApp-%s", (name) => {
  it("Scenario: Practice routes require the authorizer", () => {
    const template = templateOf(name);
    const authorizers = Object.entries(resourcesOf(template, "AWS::ApiGatewayV2::Authorizer"));
    expect(authorizers).toHaveLength(1);
    expect(authorizers[0]?.[1].Properties?.["AuthorizerType"]).toBe("JWT");
    for (const key of practiceRoutes) {
      const found = routesFor(template, key);
      expect(found, key).toHaveLength(1);
      expect(found[0]?.["AuthorizationType"], key).toBe("JWT");
      expect(found[0]?.["AuthorizerId"], key).toEqual({ Ref: authorizers[0]?.[0] });
    }
  });

  it("Scenario: Practice adds no new resource type", () => {
    const template = templateOf(name);
    // The template must hold practice before its types say anything: one Lambda behind all routes.
    const functionIds = new Set(practiceRoutes.map((key) => functionBehind(template, key)));
    expect(functionIds.size, "one Lambda behind every practice route").toBe(1);

    const { Resources } = template.toJSON() as { Resources: Record<string, { Type: string }> };
    const types = new Set(Object.values(Resources).map((resource) => resource.Type));
    expect([...types].filter((type) => !typesBefore[name].includes(type))).toEqual([]);

    // That Lambda outlasts a paused database and reaches only the database: no model and no queue.
    const fn = resourcesOf(template, "AWS::Lambda::Function")[[...functionIds][0] ?? ""]?.Properties ?? {};
    expect(fn["Timeout"]).toBe(30);
    const variables = (fn["Environment"] as { Variables?: Record<string, unknown> } | undefined)?.Variables ?? {};
    expect(ssmParameterIn(template, variables["CLUSTER_ARN"])).toBe("/vocab/base/cluster-arn");
    expect(ssmParameterIn(template, variables["DATABASE_SECRET_ARN"])).toBe(`/vocab/base/${name}/database-secret-arn`);
    expect(variables["DATABASE_NAME"]).toBe(environments[name].database);
    expect(Object.keys(variables).filter((variable) => variable.startsWith("TRANSLATION_"))).toEqual([]);

    const roleId = onlyIdIn(template, "AWS::IAM::Role", fn["Role"]);
    const statements = statementsOf(template, roleId);
    const services = statements.flatMap((statement) =>
      ([] as string[]).concat(statement.Action).map((action) => action.split(":")[0]),
    );
    expect([...new Set(services)].sort()).toEqual(["rds-data", "secretsmanager"]);
    // A managed policy could allow the model too: only the one for writing logs is attached.
    const managed = (resourcesOf(template, "AWS::IAM::Role")[roleId]?.Properties?.["ManagedPolicyArns"] ?? []) as unknown[];
    expect(managed.filter((arn) => !JSON.stringify(arn).includes("AWSLambdaBasicExecutionRole"))).toEqual([]);
  });
});
