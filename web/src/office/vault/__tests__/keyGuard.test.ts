import { describe, expect, it } from "vitest";
import { envName, findSecret, hostList, withoutSecret } from "../keyGuard";

describe("the paste guard", () => {
  it("knows the usual keys and where they go", () => {
    expect(findSecret("use sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123")).toMatchObject({ suggest: "ANTHROPIC_API_KEY", hosts: ["api.anthropic.com"] });
    expect(findSecret("here: sk_0123456789abcdef0123456789abcdef0123456789abcdef")).toMatchObject({ suggest: "ELEVENLABS_API_KEY" });
    expect(findSecret("ghp_abcdefghijklmnopqrstuvwxyz0123456789")?.kind).toBe("token");
    expect(findSecret("AKIAIOSFODNN7EXAMPLE")?.suggest).toBe("AWS_ACCESS_KEY_ID");
  });
  it("catches a password said in words, and long random tokens", () => {
    expect(findSecret("the password is hunter2!")).toMatchObject({ kind: "password", match: "hunter2!" });
    expect(findSecret("try Zx9Qm2Lp8Rt4Vb7Nc1Hk6Jd3Wf5Gs0Ae2Uy")?.match).toBe("Zx9Qm2Lp8Rt4Vb7Nc1Hk6Jd3Wf5Gs0Ae2Uy");
  });
  it("leaves ordinary messages alone", () => {
    expect(findSecret("Please book the 9am train and send me the invoice")).toBeNull();
    expect(findSecret("fixed in a94a8fe5ccb19ba61c4c0873d391e987982fbbd3")).toBeNull();
    expect(findSecret("see https://example.com/a/very/long/path/with/segments/0123456789abcdefABCDEF")).toBeNull();
  });
  it("takes the secret out and tidies names and hosts", () => {
    const hit = findSecret("key: sk-proj-abcdefghijklmnopqrstuvwxyz please")!;
    expect(withoutSecret("key: sk-proj-abcdefghijklmnopqrstuvwxyz please", hit, "$OPENAI_API_KEY")).toBe("key: $OPENAI_API_KEY please");
    expect(envName("elevenlabs api-key")).toBe("ELEVENLABS_API_KEY");
    expect(hostList("https://api.x.com/v1, *.y.org")).toEqual(["api.x.com", "*.y.org"]);
  });
});
