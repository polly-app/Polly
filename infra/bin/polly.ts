// The CDK app: one Polly stack per stage.
//
//   pnpm cdk deploy                       the real stage ("live")
//   pnpm cdk deploy -c stage=test         a throwaway test stage beside it
//   pnpm cdk deploy -c budgetEmail=you@…  with the $5 and $20 Budgets alerts
//   pnpm cdk deploy -c reserved=0         for an account too new to reserve concurrency
//
// Region: AWS_REGION / the CLI's default, else us-east-1.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { App } from "aws-cdk-lib";
import { PollyStack } from "../lib/stack";

const app = new App();
const stage = String(app.node.tryGetContext("stage") ?? "live");
if (!/^[a-z][a-z0-9-]{0,20}$/.test(stage)) throw new Error(`stage "${stage}": lower-case letters, digits and dashes`);
const webDist = fileURLToPath(new URL("../../web/dist", import.meta.url));
const skipWeb = app.node.tryGetContext("skipWeb") === "true" || app.node.tryGetContext("skipWeb") === true;

new PollyStack(app, `Polly-${stage}`, {
  stage,
  reserved: Number(app.node.tryGetContext("reserved") ?? 50),
  budgetEmail: app.node.tryGetContext("budgetEmail") || undefined,
  webDist: skipWeb ? null : existsSync(webDist) ? webDist : null,
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION ?? process.env.AWS_REGION ?? "us-east-1" },
  description: `Polly's multiplayer server (${stage}): CloudFront, S3, API Gateway, Lambda, DynamoDB, SQS`,
});
