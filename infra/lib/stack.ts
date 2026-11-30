// Polly's server on AWS, as one stack per stage (`-c stage=test` next to the real one):
//
// browser / Mac app / phone
//         │
// CloudFront (one distribution, *.cloudfront.net)
//   ├─ default, /models-opt/* ────────► S3 web bucket: web/dist
//   ├─ /join/* /pad/* ── CloudFront Function join-pad.js: shape check + 302
//   ├─ /api/* /a/* /livekit/* ─────────► API Gateway HTTP API ──► Lambda http
//   ├─ /frames/* ──────────────────────► S3 data bucket (frames/ only)
//   └─ /parties/* ── parties.js: path → query ► API Gateway WebSocket ──► Lambda socket
//
//   DynamoDB table (on-demand, TTL on exp) · S3 data bucket (agents/, frames/, spill/)
//   SQS wake queue (delays) ──► Lambda wake · Parameter Store /polly/<stage>/*
//   CloudWatch Logs (7 days) · Budgets ($5 and $20 of actual spend, when an email is given)
//
// Every resource goes with `cdk destroy`, buckets included.

import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { CfnOutput, Duration, RemovalPolicy, Size, Stack, type StackProps } from "aws-cdk-lib";
import { HttpApi, HttpStage, WebSocketApi, WebSocketStage } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration, WebSocketLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { CfnBudget } from "aws-cdk-lib/aws-budgets";
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  Function as CfFunction,
  FunctionCode,
  FunctionEventType,
  FunctionRuntime,
  OriginRequestPolicy,
  PriceClass,
  ResponseHeadersPolicy,
  ViewerProtocolPolicy,
} from "aws-cdk-lib/aws-cloudfront";
import { HttpOrigin, S3BucketOrigin } from "aws-cdk-lib/aws-cloudfront-origins";
import { AttributeType, Billing, TableV2 } from "aws-cdk-lib/aws-dynamodb";
import { Effect, PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Architecture, Code, Function as LambdaFunction, Runtime } from "aws-cdk-lib/aws-lambda";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { BlockPublicAccess, Bucket, HttpMethods } from "aws-cdk-lib/aws-s3";
import { BucketDeployment, Source } from "aws-cdk-lib/aws-s3-deployment";
import { Queue } from "aws-cdk-lib/aws-sqs";
import { StringParameter } from "aws-cdk-lib/aws-ssm";
import type { Construct } from "constructs";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export type PollyProps = StackProps & {
  stage: string;
  /** Reserved concurrency per function (0: none, for accounts whose limit is too low to reserve). */
  reserved: number;
  /** Where the Budgets alerts go; no budget without one. */
  budgetEmail?: string;
  /** web/dist to upload (tests skip it). */
  webDist?: string | null;
};

/** The WebSocket stage's name. */
export const WS_STAGE = "live";

/** The server's Lambda code: one ESM bundle (server/src/aws/handlers.ts) with three handlers,
 *  the AWS SDK clients included (pinned by server/pnpm-lock.yaml, not whatever the runtime has). */
function bundleServer(): string {
  const out = here("../.build/lambda");
  mkdirSync(out, { recursive: true });
  buildSync({
    entryPoints: [here("../../server/src/aws/handlers.ts")],
    outfile: `${out}/index.mjs`,
    bundle: true,
    platform: "node",
    target: "node24",
    format: "esm",
    sourcemap: true,
    tsconfig: here("../../server/tsconfig.json"),
    // ESM output still meets packages that call require().
    banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
    logLevel: "warning",
  });
  return out;
}

export class PollyStack extends Stack {
  constructor(scope: Construct, id: string, props: PollyProps) {
    super(scope, id, props);
    const { stage } = props;
    const params = `/polly/${stage}`;

    // --- storage ---------------------------------------------------------------------------------
    const table = new TableV2(this, "Table", {
      partitionKey: { name: "pk", type: AttributeType.STRING },
      sortKey: { name: "sk", type: AttributeType.STRING },
      billing: Billing.onDemand(),
      timeToLiveAttribute: "exp",
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const web = new Bucket(this, "Web", {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const data = new Bucket(this, "Data", {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      // Frames are read once; strokes and frames never outlive a day.
      lifecycleRules: [
        { prefix: "frames/", expiration: Duration.days(1) },
        { prefix: "strokes/", expiration: Duration.days(1) },
      ],
      // The meeting's host uploads big frames straight to a presigned URL.
      cors: [{ allowedMethods: [HttpMethods.PUT], allowedOrigins: ["*"], allowedHeaders: ["*"], maxAge: 3000 }],
    });

    // --- wakes -----------------------------------------------------------------------------------
    const dead = new Queue(this, "WakeDead", { retentionPeriod: Duration.days(4) });
    const wakes = new Queue(this, "Wake", { visibilityTimeout: Duration.seconds(30), deadLetterQueue: { queue: dead, maxReceiveCount: 3 } });

    // --- APIs ------------------------------------------------------------------------------------
    const wsApi = new WebSocketApi(this, "Sockets", { routeSelectionExpression: "$request.body.action" });
    new WebSocketStage(this, "SocketsStage", { webSocketApi: wsApi, stageName: WS_STAGE, autoDeploy: true, throttle: { rateLimit: 200, burstLimit: 400 } });
    const wsEndpoint = `https://${wsApi.apiId}.execute-api.${this.region}.amazonaws.com/${WS_STAGE}`;

    // --- functions -------------------------------------------------------------------------------
    const env = { TABLE: table.tableName, DATA_BUCKET: data.bucketName, WAKE_QUEUE: wakes.queueUrl, WS_ENDPOINT: wsEndpoint, PARAMS: params, NODE_OPTIONS: "--enable-source-maps" };
    const code = Code.fromAsset(bundleServer());
    const fn = (name: string, handler: string, timeout: number): LambdaFunction => {
      const f = new LambdaFunction(this, name, {
        code,
        handler: `index.${handler}`,
        runtime: Runtime.NODEJS_24_X,
        architecture: Architecture.ARM_64,
        memorySize: 256,
        timeout: Duration.seconds(timeout),
        environment: env,
        ...(props.reserved > 0 ? { reservedConcurrentExecutions: props.reserved } : {}),
        logGroup: new LogGroup(this, `${name}Logs`, { retention: RetentionDays.ONE_WEEK, removalPolicy: RemovalPolicy.DESTROY }),
      });
      table.grantReadWriteData(f);
      for (const prefix of ["frames/*", "agents/*", "spill/*"]) data.grantReadWrite(f, prefix);
      wakes.grantSendMessages(f);
      f.addToRolePolicy(new PolicyStatement({ effect: Effect.ALLOW, actions: ["ssm:GetParameters"], resources: [`arn:aws:ssm:${this.region}:${this.account}:parameter${params}/*`] }));
      return f;
    };
    const socketFn = fn("SocketFn", "socket", 15);
    const httpFn = fn("HttpFn", "http", 15);
    const wakeFn = fn("WakeFn", "wake", 20);
    for (const f of [socketFn, wakeFn, httpFn]) wsApi.grantManageConnections(f);
    wakeFn.addEventSource(new SqsEventSource(wakes, { batchSize: 10, reportBatchItemFailures: true }));

    wsApi.addRoute("$connect", { integration: new WebSocketLambdaIntegration("SocketOpen", socketFn) });
    wsApi.addRoute("$disconnect", { integration: new WebSocketLambdaIntegration("SocketGone", socketFn) });
    wsApi.addRoute("$default", { integration: new WebSocketLambdaIntegration("SocketMessage", socketFn) });

    const httpApi = new HttpApi(this, "Http", { createDefaultStage: false, defaultIntegration: new HttpLambdaIntegration("HttpRoute", httpFn) });
    new HttpStage(this, "HttpStage", { httpApi, autoDeploy: true, throttle: { rateLimit: 200, burstLimit: 400 } });

    // --- CloudFront ------------------------------------------------------------------------------
    const joinPad = new CfFunction(this, "JoinPad", {
      code: FunctionCode.fromFile({ filePath: here("../functions/join-pad.js") }),
      runtime: FunctionRuntime.JS_2_0,
    });
    const parties = new CfFunction(this, "Parties", {
      code: FunctionCode.fromInline(readFileSync(here("../functions/parties.js"), "utf8").replaceAll("__STAGE__", WS_STAGE)),
      runtime: FunctionRuntime.JS_2_0,
    });

    const apiHost = (id: string) => `${id}.execute-api.${this.region}.amazonaws.com`;
    const webOrigin = S3BucketOrigin.withOriginAccessControl(web);
    const api = {
      origin: new HttpOrigin(apiHost(httpApi.apiId)),
      viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
      allowedMethods: AllowedMethods.ALLOW_ALL,
      cachePolicy: CachePolicy.CACHING_DISABLED,
      originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
    };
    const dist = new Distribution(this, "Site", {
      comment: `Polly (${stage})`,
      priceClass: PriceClass.PRICE_CLASS_100,
      defaultRootObject: "office.html",
      defaultBehavior: { origin: webOrigin, viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS, cachePolicy: CachePolicy.CACHING_OPTIMIZED, compress: true },
      additionalBehaviors: {
        "/models-opt/*": { origin: webOrigin, viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS, cachePolicy: CachePolicy.CACHING_OPTIMIZED, compress: true },
        "/join/*": { origin: webOrigin, viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS, cachePolicy: CachePolicy.CACHING_DISABLED, functionAssociations: [{ function: joinPad, eventType: FunctionEventType.VIEWER_REQUEST }] },
        "/pad/*": { origin: webOrigin, viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS, cachePolicy: CachePolicy.CACHING_DISABLED, functionAssociations: [{ function: joinPad, eventType: FunctionEventType.VIEWER_REQUEST }] },
        "/api/*": api,
        "/a/*": api,
        "/livekit/*": api,
        "/frames/*": {
          origin: S3BucketOrigin.withOriginAccessControl(data),
          viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
          cachePolicy: CachePolicy.CACHING_OPTIMIZED,
          responseHeadersPolicy: ResponseHeadersPolicy.CORS_ALLOW_ALL_ORIGINS,
        },
        "/parties/*": {
          origin: new HttpOrigin(apiHost(wsApi.apiId)),
          viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
          cachePolicy: CachePolicy.CACHING_DISABLED,
          originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          functionAssociations: [{ function: parties, eventType: FunctionEventType.VIEWER_REQUEST }],
        },
      },
    });
    const publicOrigin = `https://${dist.distributionDomainName}`;

    // The Lambdas read the site's address from here (it cannot be in their environment: the
    // distribution is made after them).
    new StringParameter(this, "PublicOrigin", { parameterName: `${params}/public-origin`, stringValue: publicOrigin });

    if (props.webDist) {
      new BucketDeployment(this, "WebDeploy", {
        sources: [Source.asset(props.webDist)],
        destinationBucket: web,
        distribution: dist,
        distributionPaths: ["/*"],
        memoryLimit: 2048,
        ephemeralStorageSize: Size.gibibytes(4),
      });
    }

    // --- spend guards ----------------------------------------------------------------------------
    if (props.budgetEmail) {
      const alert = (amount: number) => ({
        notification: { notificationType: "ACTUAL", comparisonOperator: "GREATER_THAN", threshold: amount, thresholdType: "ABSOLUTE_VALUE" },
        subscribers: [{ subscriptionType: "EMAIL", address: props.budgetEmail! }],
      });
      new CfnBudget(this, "Budget", {
        budget: { budgetName: `polly-${stage}`, budgetType: "COST", timeUnit: "MONTHLY", budgetLimit: { amount: 20, unit: "USD" } },
        notificationsWithSubscribers: [alert(5), alert(20)],
      });
    }

    new CfnOutput(this, "SiteAddress", { value: publicOrigin, description: "The server's address: DEPLOYED_SERVER in web/src/office/multiplayer/config.ts" });
    new CfnOutput(this, "SocketsDirect", { value: `wss://${apiHost(wsApi.apiId)}/${WS_STAGE}`, description: "The WebSocket API without CloudFront (the fallback socket address)" });
    new CfnOutput(this, "LiveKitParams", { value: `${params}/livekit/{url,key,secret}`, description: "SecureStrings to put by hand for voice" });
  }
}
