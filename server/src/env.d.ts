// Bindings from wrangler.jsonc, on `Cloudflare.Env` so the test helpers (`cloudflare:test`) see
// them too. LiveKit secrets join here in voice-and-boardroom.
declare namespace Cloudflare {
  interface Env {
    Office: DurableObjectNamespace<import("./officeRoom").OfficeRoom>;
    CreateLimit: DurableObjectNamespace<import("./createLimit").CreateLimit>;
    ASSETS: Fetcher;
  }
}
interface Env extends Cloudflare.Env {}
