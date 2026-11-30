// The stack synthesizes, with the resources the design names and the guards in place.

import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { PollyStack } from "../lib/stack";

const synth = (extra: { budgetEmail?: string; reserved?: number } = {}) =>
  Template.fromStack(new PollyStack(new App(), "Polly-test", { stage: "test", reserved: extra.reserved ?? 50, budgetEmail: extra.budgetEmail, webDist: null, env: { region: "us-east-1" } }));

describe("stack", () => {
  const t = synth({ budgetEmail: "alerts@example.com" });
  it("has one of each piece", () => {
    const count = (type: string) => Object.keys(t.findResources(type)).length;
    expect(count("AWS::CloudFront::Distribution")).toBe(1);
    expect(count("AWS::CloudFront::Function")).toBe(2);
    expect(count("AWS::DynamoDB::GlobalTable")).toBe(1);
    expect(count("AWS::S3::Bucket")).toBe(2);
    expect(count("AWS::SQS::Queue")).toBe(2);
    expect(count("AWS::ApiGatewayV2::Api")).toBe(2);
    expect(count("AWS::Budgets::Budget")).toBe(1);
  });
  it("bills the table by request, expires items, and throttles both APIs", () => {
    t.hasResourceProperties("AWS::DynamoDB::GlobalTable", { BillingMode: "PAY_PER_REQUEST", TimeToLiveSpecification: { AttributeName: "exp", Enabled: true } });
    for (const s of Object.values(t.findResources("AWS::ApiGatewayV2::Stage")) as { Properties: { DefaultRouteSettings: { ThrottlingRateLimit: number; ThrottlingBurstLimit: number } } }[]) {
      expect(s.Properties.DefaultRouteSettings).toMatchObject({ ThrottlingRateLimit: 200, ThrottlingBurstLimit: 400 });
    }
  });
  it("reserves concurrency, keeps logs 7 days, and alerts at $5 and $20", () => {
    const fns = Object.values(t.findResources("AWS::Lambda::Function")).filter((f) => /^index\.(socket|http|wake)$/.test((f as { Properties: { Handler: string } }).Properties.Handler)) as { Properties: { ReservedConcurrentExecutions?: number } }[];
    expect(fns).toHaveLength(3);
    for (const f of fns) expect(f.Properties.ReservedConcurrentExecutions).toBe(50);
    for (const g of Object.values(t.findResources("AWS::Logs::LogGroup")) as { Properties: { RetentionInDays: number } }[]) expect(g.Properties.RetentionInDays).toBe(7);
    const budget = Object.values(t.findResources("AWS::Budgets::Budget"))[0] as { Properties: { NotificationsWithSubscribers: { Notification: { Threshold: number } }[] } };
    expect(budget.Properties.NotificationsWithSubscribers.map((n) => n.Notification.Threshold)).toEqual([5, 20]);
  });
  it("leaves out the reservation and the budget when asked", () => {
    const bare = synth({ reserved: 0 });
    expect(Object.keys(bare.findResources("AWS::Budgets::Budget"))).toHaveLength(0);
    for (const f of Object.values(bare.findResources("AWS::Lambda::Function")) as { Properties: { ReservedConcurrentExecutions?: number } }[]) {
      expect(f.Properties.ReservedConcurrentExecutions).toBeUndefined();
    }
  });
});
