import { describe, expect, it } from "vitest";
import {
  buildNoteUrl,
  computeNoteShortId,
  extractShortIdFromSlug,
  slugifyNoteName,
} from "@/lib/note-url";

describe("Clean Note URLs", () => {
  it("builds deterministic clean /n/<slug>-<8char> URLs without %20 or .md", () => {
    const repo = "lifeos";
    const path =
      "MPPSC/MP GK/01 - Geography of MP/02 - Neighbouring States of Madhya Pradesh.md";
    const url = buildNoteUrl(repo, path);

    expect(url).toMatch(
      /^\/n\/02-neighbouring-states-of-madhya-pradesh-[a-z0-9]{8}$/
    );
    expect(url).not.toContain("%20");
    expect(url).not.toContain(".md");

    const shortId = computeNoteShortId(repo, path);
    expect(shortId).toHaveLength(8);
    expect(extractShortIdFromSlug(url.replace(/^\/n\//, ""))).toBe(shortId);
  });

  it("handles diacritics and special characters cleanly", () => {
    expect(slugifyNoteName("Folder/Café & Résumé (2027).mdx")).toBe(
      "cafe-resume-2027"
    );
  });
});
