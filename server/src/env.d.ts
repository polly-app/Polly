// Bindings from wrangler.jsonc, on `Cloudflare.Env` so the test helpers (`cloudflare:test`) see
// them too. LiveKit secrets join here in voice-and-boardroom.
declare namespace Cloudflare {
  interface Env {
    Office: DurableObjectNamespace<import("./officeRoom").OfficeRoom>;
    CreateLimit: DurableObjectNamespace<import("./createLimit").CreateLimit>;
    SharedAgent: DurableObjectNamespace<import("./sharedAgents").SharedAgent>;
    PadRelay: DurableObjectNamespace<import("./padRelay").PadRelay>;
    ASSETS: Fetcher;
    // Voice and boardroom: LiveKit (secrets; `server/.dev.vars` locally, `wrangler secret put` deployed).
    LIVEKIT_URL?: string;
    LIVEKIT_API_KEY?: string;
    LIVEKIT_API_SECRET?: string;
  }
}
interface Env extends Cloudflare.Env {}
