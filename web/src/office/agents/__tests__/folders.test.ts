import { beforeAll, describe, expect, it, vi } from "vitest";

type Folders = typeof import("../folders");
let folders: Folders;
const posted: Record<string, unknown>[] = [];

beforeAll(async () => {
  // Inside Polly's app: a native message handler that answers the picker from the "system".
  vi.stubGlobal("window", {
    webkit: {
      messageHandlers: {
        polly: {
          postMessage(msg: Record<string, unknown>) {
            posted.push(msg);
            if (msg.type === "folder.pick") {
              const path = msg.prompt === "cancel" ? undefined : "/Users/ada/Developer/polly-app";
              queueMicrotask(() => window.polly?.receive({ type: "folder.picked", requestId: "someone-else", path: "/tmp/other" }));
              queueMicrotask(() => window.polly?.receive({ type: "folder.picked", requestId: msg.requestId, ...(path ? { path } : {}) }));
            }
          },
        },
      },
    },
  });
  folders = await import("../folders");
});

describe("folders", () => {
  it("shortens the home folder to ~ and names a folder by its last part", () => {
    expect(folders.shortPath("/Users/ada/Developer/polly-app")).toBe("~/Developer/polly-app");
    expect(folders.shortPath("/Users/ada")).toBe("~");
    expect(folders.shortPath("/Volumes/Work/site")).toBe("/Volumes/Work/site");
    expect(folders.folderName("/Users/ada/Developer/polly-app/")).toBe("polly-app");
  });

  it("asks the app's folder picker and takes only its own answer", async () => {
    expect(folders.canPickFolder()).toBe(true);
    await expect(folders.pickFolder("~/Developer", "Choose")).resolves.toBe("/Users/ada/Developer/polly-app");
    expect(posted.at(-1)).toMatchObject({ type: "folder.pick", start: "~/Developer", prompt: "Choose" });
  });

  it("answers null when the user cancels the picker", async () => {
    await expect(folders.pickFolder(undefined, "cancel")).resolves.toBeNull();
  });

  it("asks the app to show a folder in the Finder", () => {
    folders.revealFolder("/Users/ada/Developer/polly-app");
    expect(posted.at(-1)).toEqual({ type: "folder.reveal", path: "/Users/ada/Developer/polly-app" });
  });
});
