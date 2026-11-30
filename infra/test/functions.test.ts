// The CloudFront Functions, run on sample viewer-request events.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

type Req = { uri: string; querystring: Record<string, { value: string }>; headers: Record<string, { value: string }> };
type Res = { statusCode: number; headers?: Record<string, { value: string }> };
const load = (file: string, stage = "live") => {
  const src = readFileSync(fileURLToPath(new URL(`../functions/${file}`, import.meta.url)), "utf8").replaceAll("__STAGE__", stage);
  return new Function(`${src}; return handler;`)() as (e: { request: Req }) => Req | Res;
};
const event = (uri: string, query: Record<string, string> = {}) => ({
  request: { uri, querystring: Object.fromEntries(Object.entries(query).map(([k, v]) => [k, { value: v }])), headers: { host: { value: "d123.cloudfront.net" } } },
});

describe("join-pad.js", () => {
  const handler = load("join-pad.js");
  const code = "7K3MQ9TX0A1B2C3D";
  it("sends an invite link to the office page with the canonical code", () => {
    expect(handler(event(`/join/7k3m-q9tx-0a1b-2c3d`))).toMatchObject({ statusCode: 302, headers: { location: { value: `https://d123.cloudfront.net/office.html?join=${code}` } } });
    expect(handler(event(`/join/${code}/`))).toMatchObject({ statusCode: 302 });
    expect(handler(event("/join/short"))).toMatchObject({ statusCode: 404 });
  });
  it("sends pad links to the pad page, shared office or solo", () => {
    const pad = `${code}.${"a".repeat(32)}`;
    expect(handler(event(`/pad/${pad}`))).toMatchObject({ statusCode: 302, headers: { location: { value: `https://d123.cloudfront.net/pad.html?p=${pad}` } } });
    expect(handler(event(`/pad/solo/${pad}`))).toMatchObject({ statusCode: 302, headers: { location: { value: `https://d123.cloudfront.net/pad.html?s=${pad}` } } });
    expect(handler(event(`/pad/nope.${"a".repeat(32)}`))).toMatchObject({ statusCode: 404 });
    expect(handler(event(`/pad/${code.toLowerCase()}.${"a".repeat(32)}`))).toMatchObject({ statusCode: 404 });
  });
});

describe("parties.js", () => {
  const handler = load("parties.js", "live");
  it("moves the kind and code into the query and keeps the rest", () => {
    const out = handler(event("/parties/office/7K3MQ9TX0A1B2C3D", { _pk: "abc" })) as Req;
    expect(out.uri).toBe("/live");
    expect(out.querystring).toEqual({ _pk: { value: "abc" }, kind: { value: "office" }, code: { value: "7K3MQ9TX0A1B2C3D" } });
    expect((handler(event("/parties/pad-relay/7K3MQ9TX0A1B2C3D")) as Req).querystring.kind.value).toBe("pad-relay");
  });
  it("refuses other paths", () => {
    expect(handler(event("/parties/office"))).toMatchObject({ statusCode: 404 });
  });
});
