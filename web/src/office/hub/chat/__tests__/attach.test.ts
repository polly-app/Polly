import { describe, expect, it } from "vitest";
import { blocks } from "../agui";
import type { ChatItem } from "../chatModel";
import { pastedFiles, sizeWords } from "../attach";

const clip = (text: string, files: File[]) => ({
  clipboardData: { files: files as unknown as FileList, getData: (type: string) => (type === "text/plain" ? text : "") } as unknown as DataTransfer,
});
const png = new File([new Uint8Array([1, 2, 3])], "image.png", { type: "image/png" });
const pdf = new File([new Uint8Array([1])], "Brief.pdf", { type: "application/pdf" });

describe("attaching files", () => {
  it("takes pasted pictures and files, but a picture of copied cells or text is text", () => {
    expect(pastedFiles(clip("", [png]))).toEqual([png]);
    expect(pastedFiles(clip("Brief.pdf", [pdf]))).toEqual([pdf]);
    expect(pastedFiles(clip("Photo.png", [png]))).toEqual([png]);
    expect(pastedFiles(clip("a\tb\n1\t2", [png]))).toEqual([]);
    expect(pastedFiles(clip("hello", []))).toEqual([]);
  });

  it("says sizes in words", () => {
    expect(sizeWords(900)).toBe("900 B");
    expect(sizeWords(20 * 1024)).toBe("20 KB");
    expect(sizeWords(3.25 * 1024 * 1024)).toBe("3.3 MB");
  });

  it("keeps your message's files with it, and shows a message that is only files", () => {
    const file = { id: "abc__plan.pdf", name: "plan.pdf", mime: "application/pdf", size: 10 };
    const items: ChatItem[] = [{ kind: "message", ts: 1, message: { id: "u", role: "user", text: "", streaming: false, ts: 1, files: [file] } }];
    expect(blocks(items)).toEqual([{ kind: "user", id: "u", text: "", ts: 1, files: [file] }]);
  });
});
