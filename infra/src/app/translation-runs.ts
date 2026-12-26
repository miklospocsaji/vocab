import { Duration } from "aws-cdk-lib";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import { Queue, QueueEncryption, type IQueue } from "aws-cdk-lib/aws-sqs";
import { StringParameter } from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";
import { nodeFunction } from "../lambda.ts";
import { parameters } from "../parameters.ts";
import type { DatabaseAccess } from "./database.ts";

// Background translation runs: the API queues one message per word, and the worker translates
// them. Access is granted on the functions' roles only, so the queues need no queue policy.

/** Deliveries before a message goes to the dead-letter queue: 3 tries, and room for throttled calls. */
const MAX_RECEIVES = 10;
/** The account allows 10 concurrent Lambdas and 100 model requests a minute, shared by `test` and `prod`. */
const MAX_CONCURRENCY = 5;

export interface TranslationRunsProps {
  readonly database: DatabaseAccess;
  readonly environmentName: string;
}

export class TranslationRuns extends Construct {
  /** The queue of words to translate, for the API to send to. */
  readonly queue: IQueue;

  constructor(scope: Construct, id: string, props: TranslationRunsProps) {
    super(scope, id);
    const deadLetterQueue = new Queue(this, "DeadLetterQueue", {
      retentionPeriod: Duration.days(14),
      encryption: QueueEncryption.SQS_MANAGED,
    });
    const queue = new Queue(this, "Queue", {
      // Longer than the worker's timeout, and the wait before a failed or throttled word's next try.
      visibilityTimeout: Duration.seconds(90),
      deadLetterQueue: { queue: deadLetterQueue, maxReceiveCount: MAX_RECEIVES },
      encryption: QueueEncryption.SQS_MANAGED,
    });

    const modelArn = StringParameter.valueForStringParameter(this, parameters.translationModelArn(props.environmentName));
    const worker = nodeFunction(this, "TranslationWorkerFunction", {
      entry: "app/api/src/handlers/translation-worker.ts",
      description: "Translation worker: translates the queued words of translation runs",
      environment: {
        ...props.database.environment,
        TRANSLATION_MODEL_ARN: modelArn,
        MAX_RECEIVES: String(MAX_RECEIVES),
      },
      timeout: Duration.seconds(60),
    });
    props.database.grant(worker);
    worker.addToRolePolicy(new PolicyStatement({ actions: ["bedrock:InvokeModel"], resources: [modelArn] }));
    // One message per invocation is one model call at a time, so the concurrency limits the model calls too.
    worker.addEventSource(
      new SqsEventSource(queue, { batchSize: 1, maxConcurrency: MAX_CONCURRENCY, reportBatchItemFailures: true }),
    );

    this.queue = queue;
  }
}
