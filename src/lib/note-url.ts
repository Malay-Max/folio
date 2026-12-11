function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministic, browser- & Node-safe 8-character short ID derived from
 * (repoSlug, notePath) so URLs remain stable across git re-indexes.
 */
export function computeNoteShortId(repoSlug: string, notePath: string): string {
  const key = `${repoSlug}:${notePath}`;
  const hi = fnv1a32(key, 0x811c9dc5).toString(36).padStart(4, "0").slice(-4);
  const lo = fnv1a32(key, 0x01000193).toString(36).padStart(4, "0").slice(-4);
  return `${hi}${lo}`;
}

export function slugifyNoteName(notePath: string): string {
  const base = (notePath.split("/").pop() || "note")
    .replace(/\.(md|markdown|mdx)$/i, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return base || "note";
}

export function buildNoteUrl(repoSlug: string, notePath: string): string {
  const slug = slugifyNoteName(notePath);
  const shortId = computeNoteShortId(repoSlug, notePath);
  return `/n/${slug}-${shortId}`;
}

export function extractShortIdFromSlug(slugParam: string): string {
  const decoded = decodeURIComponent(slugParam).trim();
  const idx = decoded.lastIndexOf("-");
  return idx >= 0 ? decoded.slice(idx + 1) : decoded;
}
