// Phone calls as the backend sends them (backend `calls/models.py`).

export type CallStatus = "needs_setup" | "waiting" | "ringing" | "live" | "wrapping" | "done" | "failed" | "cancelled";
export type Outcome = "done" | "partly" | "not_done" | "unknown";

export type Brief = {
  to: string;
  callee: string;
  goal: string;
  details: string;
  flexibility: string;
  neverAgreeTo: string;
  mayShare: string;
  questions: string[];
  language: string;
  opening: string;
  shareCallback: boolean;
};

export type Line = { role: "agent" | "them"; text: string; at: number };

export type CallResult = { outcome: Outcome; summary: string; agreed: string; reference: string; followUp: string; answers: string };

export type Call = {
  id: string;
  agentId: string;
  agentName: string;
  brief: Brief;
  status: CallStatus;
  createdAt: number;
  startedAt: number;
  answeredAt: number;
  endedAt: number;
  fromNumber: string;
  conversationId: string;
  callSid: string;
  transcript: Line[];
  result: CallResult | null;
  duration: number;
  error: string;
  endedBy: string;
  test: boolean;
  activityId: string;
  askId: string;
};

/** What the chat keeps of a call (the card step), for when the call is not loaded. */
export type CallCardData = {
  type: "call";
  title: string;
  note: string;
  callId: string;
  askId?: string | null;
  status?: CallStatus;
  callee?: string;
  to?: string;
  outcome?: Outcome | null;
  summary?: string;
};

export type PhoneSetup = {
  source: "elevenlabs" | "fake";
  hasKey: boolean;
  twilioSid: string;
  hasTwilioToken: boolean;
  fromNumber: string;
  myNumber: string;
  voiceId: string;
  voiceName: string;
  language: string;
  callerName: string;
  ready: boolean;
  numberReady: boolean;
  agentReady: boolean;
  problem: string;
  languages: Record<string, string>;
};

export type SetupUpdate = Partial<{
  elevenlabsKey: string;
  twilioSid: string;
  twilioToken: string;
  fromNumber: string;
  myNumber: string;
  voiceId: string;
  voiceName: string;
  language: string;
  callerName: string;
}>;

export type Voice = { id: string; name: string; about: string; preview: string };

export const isCallAskId = (id: string): boolean => id.startsWith("callask-");

export const OPEN: readonly CallStatus[] = ["needs_setup", "waiting"];
export const ON: readonly CallStatus[] = ["ringing", "live", "wrapping"];
