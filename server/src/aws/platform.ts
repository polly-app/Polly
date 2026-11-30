// The ports on AWS: API Gateway sends to sockets, SQS carries wakes, S3 keeps blobs, Parameter
// Store keeps the LiveKit keys and the site's own address. One set per Lambda container.
//
// Environment (set by infra/lib/stack.ts): TABLE, DATA_BUCKET, WAKE_QUEUE (URL), WS_ENDPOINT
// (https://<api>.execute-api.<region>.amazonaws.com/<stage>), PARAMS (/polly/<stage>).

import { ApiGatewayManagementApiClient, DeleteConnectionCommand, GoneException, PostToConnectionCommand } from "@aws-sdk/client-apigatewaymanagementapi";
import { DeleteObjectCommand, GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import { GetParametersCommand, SSMClient } from "@aws-sdk/client-ssm";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Blobs, LiveKitKeys, Ports, Sender, Wake, Waker } from "../ports";
import { DynamoStore } from "./store";

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
};

class GatewaySender implements Sender {
  private readonly api: ApiGatewayManagementApiClient;
  constructor(endpoint: string) {
    this.api = new ApiGatewayManagementApiClient({ endpoint });
  }
  async send(connId: string, data: string): Promise<"ok" | "gone"> {
    try {
      await this.api.send(new PostToConnectionCommand({ ConnectionId: connId, Data: new TextEncoder().encode(data) }));
      return "ok";
    } catch (e) {
      if (e instanceof GoneException) return "gone";
      throw e;
    }
  }
  async close(connId: string, code: number, reason: string) {
    if ((await this.send(connId, JSON.stringify({ t: "closing", code, reason }))) === "gone") return;
    try {
      await this.api.send(new DeleteConnectionCommand({ ConnectionId: connId }));
    } catch (e) {
      if (!(e instanceof GoneException)) throw e;
    }
  }
}

/** SQS delays whole seconds up to 15 minutes; a later wake comes early and is queued again. */
class QueueWaker implements Waker {
  private readonly sqs = new SQSClient({});
  constructor(private readonly queue: string) {}
  async at(w: Wake) {
    const delay = Math.min(900, Math.max(0, Math.ceil((w.at - Date.now()) / 1000)));
    await this.sqs.send(new SendMessageCommand({ QueueUrl: this.queue, MessageBody: JSON.stringify(w), DelaySeconds: delay }));
  }
}

class BucketBlobs implements Blobs {
  private readonly s3 = new S3Client({});
  constructor(
    private readonly bucket: string,
    private readonly origin: () => string,
  ) {}
  async put(key: string, body: string) {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: "application/json" }));
  }
  async get(key: string): Promise<string | null> {
    try {
      const got = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return (await got.Body?.transformToString("utf-8")) ?? null;
    } catch (e) {
      if (e instanceof NoSuchKey || (e as { name?: string }).name === "NoSuchKey") return null;
      throw e;
    }
  }
  async delete(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
  async signPut(key: string, size: number) {
    return getSignedUrl(this.s3, new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentLength: size }), { expiresIn: 300 });
  }
  publicUrl(key: string) {
    return `${this.origin()}/${key}`;
  }
}

type Params = { origin: string; liveKit: LiveKitKeys | null };

/** The site's address and the LiveKit keys, read once per container (SecureStrings decrypted). */
async function readParams(prefix: string): Promise<Params> {
  const ssm = new SSMClient({});
  const names = ["public-origin", "livekit/url", "livekit/key", "livekit/secret"].map((n) => `${prefix}/${n}`);
  const got = await ssm.send(new GetParametersCommand({ Names: names, WithDecryption: true }));
  const by = new Map((got.Parameters ?? []).map((p) => [p.Name!, p.Value ?? ""]));
  const [origin, url, key, secret] = names.map((n) => by.get(n) ?? "");
  // A parameter made by hand but not filled in yet holds "-".
  const real = (v: string) => (v && v !== "-" ? v : "");
  return { origin: origin.replace(/\/$/, ""), liveKit: real(url) && real(key) && real(secret) ? { url, key, secret } : null };
}

let ready: Promise<Ports> | null = null;

/** The ports for this container. */
export function awsPorts(): Promise<Ports> {
  ready ??= (async () => {
    const params = await readParams(need("PARAMS"));
    const blobs = new BucketBlobs(need("DATA_BUCKET"), () => params.origin);
    return {
      store: new DynamoStore(need("TABLE"), blobs),
      sender: new GatewaySender(need("WS_ENDPOINT")),
      waker: new QueueWaker(need("WAKE_QUEUE")),
      blobs,
      publicOrigin: params.origin,
      liveKit: async () => params.liveKit,
      log: (line: string) => console.log(line),
    };
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}
