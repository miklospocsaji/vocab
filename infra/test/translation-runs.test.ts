import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { environments, type EnvironmentName } from "../config.ts";
import { AppStack } from "../src/app-stack.ts";
import { account, dummyIds, fakeWebDist, newApp, policiesAllowing, region, resourcesOf, zoneName } from "./helpers.ts";

type Properties = Record<string, unknown>;
interface Statement {
  readonly Effect: string;
  readonly Action: string | string[];
  readonly Resource: unknown;
}

const names = ["test", "prod"] as const;
const PATH = "/trajectories/{id}/translation-run";

/** The resource types of both app stacks before translation runs were added. */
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
  "AWS::Lambda::Function",
  "AWS::Lambda::LayerVersion",
  "AWS::Lambda::Permission",
  "AWS::Logs::LogGroup",
  "AWS::Route53::RecordSet",
  "AWS::S3::Bucket",
  "AWS::S3::BucketPolicy",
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

/** The properties of the resource `id` of `type`; fails the test when there is none. */
function propertiesOf(template: Template, type: string, id: string): Properties {
  const resource = resourcesOf(template, type)[id];
  expect(resource, `${type} ${id}`).toBeDefined();
  return resource?.Properties ?? {};
}

/** The logical id in `{ "Fn::GetAtt": [id, "Arn"] }`. */
function arnOf(value: unknown): string {
  const [id, attribute] = (value as { "Fn::GetAtt"?: [string, string] } | undefined)?.["Fn::GetAtt"] ?? [];
  expect(attribute, `an Arn in ${JSON.stringify(value)}`).toBe("Arn");
  return id ?? "";
}

/** The logical id of the function that an event source mapping's `FunctionName` or an integration's URI names. */
function functionIn(template: Template, value: unknown): string {
  const text = JSON.stringify(value);
  const ids = Object.keys(resourcesOf(template, "AWS::Lambda::Function")).filter((id) => text.includes(`"${id}"`));
  expect(ids, `one function in ${text}`).toHaveLength(1);
  return ids[0] ?? "";
}

function onlyMapping(template: Template): Properties {
  const mappings = Object.values(resourcesOf(template, "AWS::Lambda::EventSourceMapping"));
  expect(mappings, "event source mappings").toHaveLength(1);
  return mappings[0]?.Properties ?? {};
}

function variablesOf(fn: Properties): Record<string, unknown> {
  return (fn["Environment"] as { Variables?: Record<string, unknown> } | undefined)?.Variables ?? {};
}

function workerOf(template: Template): Properties {
  return propertiesOf(template, "AWS::Lambda::Function", functionIn(template, onlyMapping(template)["FunctionName"]));
}

function routesFor(template: Template, key: string): Properties[] {
  return Object.values(resourcesOf(template, "AWS::ApiGatewayV2::Route"))
    .map((route) => route.Properties ?? {})
    .filter((route) => route["RouteKey"] === key);
}

/** The function behind the one route `key`. */
function functionBehind(template: Template, key: string): Properties {
  const routes = routesFor(template, key);
  expect(routes, key).toHaveLength(1);
  const target = JSON.stringify(routes[0]?.["Target"]);
  const integrations = Object.entries(resourcesOf(template, "AWS::ApiGatewayV2::Integration"));
  const found = integrations.filter(([id]) => target.includes(`"${id}"`));
  expect(found, `the integration of ${key}`).toHaveLength(1);
  const uri = found[0]?.[1].Properties?.["IntegrationUri"];
  return propertiesOf(template, "AWS::Lambda::Function", functionIn(template, uri));
}

/** Every statement of the policies on the role `id`, attached or inline. */
function statementsOf(template: Template, id: string): Statement[] {
  const attached = Object.values(resourcesOf(template, "AWS::IAM::Policy"))
    .map((policy) => policy.Properties as { PolicyDocument: { Statement: Statement[] }; Roles: { Ref?: string }[] })
    .filter((policy) => policy.Roles.some((role) => role.Ref === id));
  const inline = (propertiesOf(template, "AWS::IAM::Role", id)["Policies"] ?? []) as {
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

describe.each(names)("translation runs in VocabApp-%s", (name) => {
  it("Scenario: Run routes require the authorizer", () => {
    const template = templateOf(name);
    const authorizers = Object.entries(resourcesOf(template, "AWS::ApiGatewayV2::Authorizer"));
    expect(authorizers).toHaveLength(1);
    expect(authorizers[0]?.[1].Properties?.["AuthorizerType"]).toBe("JWT");
    for (const method of ["GET", "POST"]) {
      const found = routesFor(template, `${method} ${PATH}`);
      expect(found, method).toHaveLength(1);
      expect(found[0]?.["AuthorizationType"], method).toBe("JWT");
      expect(found[0]?.["AuthorizerId"], method).toEqual({ Ref: authorizers[0]?.[0] });
    }
  });

  it("Scenario: Stack defines the queue, dead-letter queue and worker", () => {
    const template = templateOf(name);
    const mapping = onlyMapping(template);
    const queueId = arnOf(mapping["EventSourceArn"]);
    const queue = propertiesOf(template, "AWS::SQS::Queue", queueId);
    const redrive = queue["RedrivePolicy"] as { deadLetterTargetArn: unknown; maxReceiveCount: number } | undefined;
    const deadLetterId = arnOf(redrive?.deadLetterTargetArn);
    propertiesOf(template, "AWS::SQS::Queue", deadLetterId);
    expect(deadLetterId).not.toBe(queueId);

    const worker = workerOf(template);
    const timeout = worker["Timeout"] as number;
    expect(timeout).toBeGreaterThan(20);
    // SQS refuses a mapping whose queue shows a message again before the worker has finished.
    expect(queue["VisibilityTimeout"]).toBeGreaterThanOrEqual(timeout);
    // The worker retries by reporting the message, and must know which delivery is its last.
    expect(mapping["FunctionResponseTypes"]).toEqual(["ReportBatchItemFailures"]);
    expect(variablesOf(worker)["MAX_RECEIVES"]).toBe(String(redrive?.maxReceiveCount));

    // The start route's Lambda sends to that same queue.
    const starter = functionBehind(template, `POST ${PATH}`);
    expect(variablesOf(starter)["TRANSLATION_QUEUE_URL"]).toEqual({ Ref: queueId });
    const send = policiesAllowing(template, "sqs:SendMessage").filter((policy) =>
      (policy.roles as { Ref?: string }[]).some((role) => role.Ref === arnOf(starter["Role"])),
    );
    const sendTargets = send.flatMap((policy) => policy.statements as Statement[]).map((statement) => statement.Resource);
    expect(sendTargets).toEqual([{ "Fn::GetAtt": [queueId, "Arn"] }]);
  });

  it("Scenario: Worker runs at most five at once", () => {
    expect(onlyMapping(templateOf(name))["ScalingConfig"]).toEqual({ MaximumConcurrency: 5 });
  });

  it("Scenario: Worker may invoke only the configured model", () => {
    const template = templateOf(name);
    const parameter = `/vocab/base/${name}/translation-model-arn`;
    const worker = workerOf(template);
    expect(ssmParameterIn(template, variablesOf(worker)["TRANSLATION_MODEL_ARN"])).toBe(parameter);

    const statements = statementsOf(template, arnOf(worker["Role"]));
    // An action such as `*` or `bed*` would allow Bedrock too.
    const actionsOf = (statement: Statement): string[] => ([] as string[]).concat(statement.Action);
    expect(statements.flatMap(actionsOf).filter((action) => action.split(":")[0]?.includes("*"))).toEqual([]);
    const bedrock = statements.filter((statement) => actionsOf(statement).some((action) => action.startsWith("bedrock:")));
    expect(bedrock.length).toBeGreaterThan(0);
    for (const statement of bedrock) {
      expect(statement.Effect).toBe("Allow");
      expect(actionsOf(statement)).toEqual(["bedrock:InvokeModel"]);
      const resources = ([] as unknown[]).concat(statement.Resource);
      expect(resources.map((resource) => ssmParameterIn(template, resource))).toEqual([parameter]);
    }
  });

  it("Scenario: Only queues and the event source mapping are new resource types", () => {
    const { Resources } = templateOf(name).toJSON() as { Resources: Record<string, { Type: string }> };
    const types = [...new Set(Object.values(Resources).map((resource) => resource.Type))];
    const added = types.filter((type) => !typesBefore[name].includes(type)).sort();
    expect(added).toEqual(["AWS::Lambda::EventSourceMapping", "AWS::SQS::Queue"]);
    expect(types).not.toContain("AWS::SQS::QueuePolicy");
  });
});
