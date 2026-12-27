import { Duration } from "aws-cdk-lib";
import { CorsHttpMethod, DomainName, HttpApi, HttpMethod, HttpNoneAuthorizer, HttpStage } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { Certificate } from "aws-cdk-lib/aws-certificatemanager";
import { AaaaRecord, ARecord, RecordTarget, type IHostedZone } from "aws-cdk-lib/aws-route53";
import { ApiGatewayv2DomainProperties } from "aws-cdk-lib/aws-route53-targets";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import type { IQueue } from "aws-cdk-lib/aws-sqs";
import { StringParameter } from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";
import { nodeFunction } from "../lambda.ts";
import { parameters } from "../parameters.ts";
import type { DatabaseAccess } from "./database.ts";

// The API: an HTTP API on the environment's domain, with `GET /health`.

export interface ApiProps {
  readonly domainName: string;
  /** The only origin CORS allows, such as `https://test.vocab.logtion.app`. */
  readonly webOrigin: string;
  readonly zone: IHostedZone;
  readonly database: DatabaseAccess;
  readonly commit: string;
  readonly environmentName: string;
  /** Where starting a translation run queues its words. */
  readonly translationQueue: IQueue;
  readonly auth: { readonly issuerUrl: string; readonly clientId: string; readonly userInfoUrl: string };
}

export class Api extends Construct {
  readonly url: string;

  constructor(scope: Construct, id: string, props: ApiProps) {
    super(scope, id);
    const certificateArn = StringParameter.valueForStringParameter(this, parameters.apiCertificateArn);
    const domain = new DomainName(this, "Domain", {
      domainName: props.domainName,
      certificate: Certificate.fromCertificateArn(this, "Certificate", certificateArn),
    });

    const api = new HttpApi(this, "HttpApi", {
      defaultAuthorizer: new HttpJwtAuthorizer("Jwt", props.auth.issuerUrl, { jwtAudience: [props.auth.clientId] }),
      description: `Kindle Vocab API (${props.domainName})`,
      createDefaultStage: false,
      corsPreflight: {
        allowOrigins: [props.webOrigin],
        allowMethods: [CorsHttpMethod.ANY],
        allowHeaders: ["authorization", "content-type"],
        maxAge: Duration.hours(1),
      },
    });
    // The default stage, created by hand for its throttling: a cost guard.
    new HttpStage(this, "DefaultStage", {
      httpApi: api,
      stageName: "$default",
      autoDeploy: true,
      throttle: { rateLimit: 20, burstLimit: 40 },
      domainMapping: { domainName: domain },
    });

    const health = nodeFunction(this, "HealthFunction", {
      entry: "app/api/src/handlers/health.ts",
      description: "GET /health: answers whether the API reaches its database",
      environment: { ...props.database.environment, COMMIT: props.commit },
    });
    props.database.grant(health);
    api.addRoutes({ path: "/health", methods: [HttpMethod.GET], integration: new HttpLambdaIntegration("Health", health),
      authorizer: new HttpNoneAuthorizer(),
    });

    const me = nodeFunction(this, "MeFunction", {
      entry: "app/api/src/handlers/me.ts",
      description: "GET /me: returns the caller as an app user",
      environment: { ...props.database.environment, USERINFO_URL: props.auth.userInfoUrl },
    });
    props.database.grant(me);
    api.addRoutes({ path: "/me", methods: [HttpMethod.GET], integration: new HttpLambdaIntegration("Me", me) });

    const trajectories = nodeFunction(this, "TrajectoriesFunction", {
      entry: "app/api/src/handlers/trajectories.ts",
      description: "/trajectories: lists, creates, renames and deletes the caller's trajectories",
      environment: { ...props.database.environment, USERINFO_URL: props.auth.userInfoUrl },
    });
    props.database.grant(trajectories);
    const trajectoriesIntegration = new HttpLambdaIntegration("Trajectories", trajectories);
    api.addRoutes({ path: "/trajectories", methods: [HttpMethod.GET, HttpMethod.POST], integration: trajectoriesIntegration });
    api.addRoutes({
      path: "/trajectories/{id}",
      methods: [HttpMethod.PATCH, HttpMethod.DELETE],
      integration: trajectoriesIntegration,
    });

    const uploads = nodeFunction(this, "UploadsFunction", {
      entry: "app/api/src/handlers/uploads.ts",
      description: "POST /trajectories/{id}/uploads: imports a Kindle vocab.db into a trajectory",
      environment: { ...props.database.environment },
      timeout: Duration.seconds(30),
    });
    props.database.grant(uploads);
    api.addRoutes({
      path: "/trajectories/{id}/uploads",
      methods: [HttpMethod.POST],
      integration: new HttpLambdaIntegration("Uploads", uploads),
    });

    const modelArn = StringParameter.valueForStringParameter(this, parameters.translationModelArn(props.environmentName));
    const browse = nodeFunction(this, "BrowseFunction", {
      entry: "app/api/src/handlers/browse.ts",
      description: "GET /trajectories/{id}, its words and a word's lookups: browses a trajectory",
      environment: {
        ...props.database.environment,
        TRANSLATION_MODEL_ARN: modelArn,
        TRANSLATION_QUEUE_URL: props.translationQueue.queueUrl,
      },
      timeout: Duration.seconds(30),
    });
    props.database.grant(browse);
    props.translationQueue.grantSendMessages(browse);
    browse.addToRolePolicy(new PolicyStatement({ actions: ["bedrock:InvokeModel"], resources: [modelArn] }));
    const browseIntegration = new HttpLambdaIntegration("Browse", browse);
    api.addRoutes({ path: "/trajectories/{id}", methods: [HttpMethod.GET], integration: browseIntegration });
    api.addRoutes({ path: "/trajectories/{id}/words", methods: [HttpMethod.GET], integration: browseIntegration });
    api.addRoutes({
      path: "/trajectories/{id}/words/{wordId}/lookups",
      methods: [HttpMethod.GET],
      integration: browseIntegration,
    });
    api.addRoutes({
      path: "/trajectories/{id}/words/{wordId}/translation",
      methods: [HttpMethod.GET, HttpMethod.POST],
      integration: browseIntegration,
    });
    api.addRoutes({
      path: "/trajectories/{id}/translation-run",
      methods: [HttpMethod.GET, HttpMethod.POST],
      integration: browseIntegration,
    });

    // Apart from Browse, so that practising has no permission to call the translation model.
    const practice = nodeFunction(this, "PracticeFunction", {
      entry: "app/api/src/handlers/practice.ts",
      description: "/trajectories/{id}/practice-sets and practice-sessions: practises a trajectory's words",
      environment: { ...props.database.environment },
      timeout: Duration.seconds(30),
    });
    props.database.grant(practice);
    const practiceIntegration = new HttpLambdaIntegration("Practice", practice);
    api.addRoutes({
      path: "/trajectories/{id}/practice-sets",
      methods: [HttpMethod.GET, HttpMethod.POST],
      integration: practiceIntegration,
    });
    api.addRoutes({
      path: "/trajectories/{id}/practice-sets/{setId}",
      methods: [HttpMethod.DELETE],
      integration: practiceIntegration,
    });
    api.addRoutes({
      path: "/trajectories/{id}/practice-sets/{setId}/sessions",
      methods: [HttpMethod.POST],
      integration: practiceIntegration,
    });
    api.addRoutes({
      path: "/trajectories/{id}/practice-sessions/{sessionId}",
      methods: [HttpMethod.GET],
      integration: practiceIntegration,
    });
    api.addRoutes({
      path: "/trajectories/{id}/practice-sessions/{sessionId}/answers",
      methods: [HttpMethod.POST],
      integration: practiceIntegration,
    });
    api.addRoutes({
      path: "/trajectories/{id}/practice-sessions/{sessionId}/end",
      methods: [HttpMethod.POST],
      integration: practiceIntegration,
    });

    const target = RecordTarget.fromAlias(
      new ApiGatewayv2DomainProperties(domain.regionalDomainName, domain.regionalHostedZoneId),
    );
    new ARecord(this, "AliasA", { zone: props.zone, recordName: props.domainName, target });
    new AaaaRecord(this, "AliasAaaa", { zone: props.zone, recordName: props.domainName, target });

    this.url = `https://${props.domainName}`;
  }
}
