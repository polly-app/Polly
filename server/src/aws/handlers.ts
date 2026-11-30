// The three Lambda handlers (bundled from this file by infra/lib/stack.ts):
//
// | Handler | Behind                                              | Does                                   |
// | socket  | API Gateway WebSocket: $connect, $disconnect, $default | runtime.connected / disconnected / message |
// | http    | API Gateway HTTP API (CloudFront /api/*, /a/*, /livekit/*) | handleHttp                          |
// | wake    | SQS polly-wake                                      | runtime.woke for each message          |

import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2, SQSBatchResponse, SQSEvent } from "aws-lambda";
import { codeHint } from "@polly/net";
import { handleHttp, socketHome } from "../http";
import { originAllowed } from "../origin";
import type { Wake } from "../ports";
import { connected, disconnected, message, woke } from "../runtime/runtime";
import type { Ports } from "../ports";
import { awsPorts } from "./platform";

/** Where the handlers get their ports (tests put their own in). */
export const portsSource: { get(): Promise<Ports> } = { get: awsPorts };

type SocketEvent = APIGatewayProxyWebsocketEventV2 & { headers?: Record<string, string | undefined>; queryStringParameters?: Record<string, string | undefined> };

const header = (h: Record<string, string | undefined> | undefined, name: string): string | null => {
  if (!h) return null;
  for (const [k, v] of Object.entries(h)) if (k.toLowerCase() === name && v !== undefined) return v;
  return null;
};

export async function socket(event: SocketEvent): Promise<APIGatewayProxyResultV2> {
  const ports = await portsSource.get();
  const { connectionId, routeKey } = event.requestContext;
  try {
    if (routeKey === "$connect") {
      // CloudFront's parties.js turned /parties/<kind>/<code> into ?kind=&code=.
      const q = event.queryStringParameters ?? {};
      const home = socketHome(q.kind ?? null, q.code ?? null);
      if (!home) return { statusCode: 404 };
      if (!originAllowed(header(event.headers, "origin"), ports.publicOrigin)) return { statusCode: 403 };
      // API Gateway cannot send to a socket during $connect: what the room says waits in its record.
      await connected(ports, connectionId, home, true);
      return { statusCode: 200 };
    }
    if (routeKey === "$disconnect") {
      await disconnected(ports, connectionId);
      return { statusCode: 200 };
    }
    const body = event.body ?? "";
    await message(ports, connectionId, event.isBase64Encoded ? Buffer.from(body, "base64").toString("utf8") : body);
    return { statusCode: 200 };
  } catch (e) {
    console.error(`[socket ${routeKey}] ${String(e)}`);
    return { statusCode: routeKey === "$connect" ? 500 : 200 };
  }
}

export async function http(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const ports = await portsSource.get();
  const headers = new Headers();
  for (const [k, v] of Object.entries(event.headers ?? {})) if (v !== undefined) headers.set(k, v);
  const method = event.requestContext.http.method;
  const url = `${ports.publicOrigin}${event.rawPath}${event.rawQueryString ? `?${event.rawQueryString}` : ""}`;
  const body = event.body === undefined ? undefined : event.isBase64Encoded ? Buffer.from(event.body, "base64") : event.body;
  const request = new Request(url, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : body });
  try {
    const res = (await handleHttp(ports, request)) ?? new Response("Not found", { status: 404 });
    const out: Record<string, string> = {};
    res.headers.forEach((v, k) => (out[k] = v));
    const bytes = Buffer.from(await res.arrayBuffer());
    const text = /^(text\/|application\/json)/.test(res.headers.get("content-type") ?? "text/plain");
    return { statusCode: res.status, headers: out, body: text ? bytes.toString("utf8") : bytes.toString("base64"), isBase64Encoded: !text };
  } catch (e) {
    console.error(`[http ${method} ${event.rawPath.replace(/[0-9A-Z]{16}/g, (c) => codeHint(c))}] ${String(e)}`);
    return { statusCode: 500, body: "" };
  }
}

export async function wake(event: SQSEvent): Promise<SQSBatchResponse> {
  const ports = await portsSource.get();
  const failures: SQSBatchResponse["batchItemFailures"] = [];
  await Promise.all(
    event.Records.map(async (r) => {
      try {
        const w = JSON.parse(r.body) as Wake;
        if ((w.kind === "office" || w.kind === "relay") && typeof w.name === "string" && typeof w.at === "number") await woke(ports, w);
      } catch (e) {
        console.error(`[wake] ${String(e)}`);
        failures.push({ itemIdentifier: r.messageId });
      }
    }),
  );
  return { batchItemFailures: failures };
}
