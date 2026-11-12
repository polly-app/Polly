// Messaging between web surfaces and the native app.
//
// web -> native: window.webkit.messageHandlers.polly.postMessage(msg)
// native -> web: the app calls window.polly.receive(msg) via evaluateJavaScript

export type BridgeMessage = { type: string; [key: string]: unknown };

type Listener = (msg: BridgeMessage) => void;

declare global {
  interface Window {
    webkit?: { messageHandlers?: { polly?: { postMessage(msg: unknown): void } } };
    polly?: { receive(msg: BridgeMessage): void };
  }
}

const listeners = new Set<Listener>();

window.polly = {
  receive(msg) {
    listeners.forEach((l) => l(msg));
  },
};

export const isNative = () => Boolean(window.webkit?.messageHandlers?.polly);

export function send(msg: BridgeMessage): void {
  if (isNative()) {
    window.webkit!.messageHandlers!.polly!.postMessage(msg);
  } else {
    console.debug("[bridge:browser]", msg);
  }
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
