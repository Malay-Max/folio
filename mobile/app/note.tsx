import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent, type WebViewProps } from "react-native-webview";

const SafeWebView = WebView as unknown as React.ComponentType<
  WebViewProps & { ref?: React.Ref<WebView> }
>;
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  createShareLinkApi,
  fetchRenderedNote,
  getStoredServerUrl,
  getStoredToken,
  queryQuizQuestionsApi,
  saveNoteProgress,
  startPracticeSessionApi,
  toggleNoteBookmark,
} from "@/lib/api";
import { getOfflineNote } from "@/lib/offlineStore";
import { useApp } from "@/context/AppContext";
import type { HeadingItem, NoteQuizConfig } from "@/lib/types";
import {
  FlipFlashcard3D,
  SpringPressable,
} from "@/components/ui/MotionPrimitives";
import {
  COLORS,
  FONTS,
  RADII,
  READER_PAPER_THEMES,
  SHADOWS,
  type ReaderPaperMode,
} from "@/theme/tokens";

function extractCalloutInnerBlock(html: string, startIdx: number, tag: "details" | "div"): string {
  const openRe = new RegExp(`<${tag}\\b`, "gi");
  const closeRe = new RegExp(`</${tag}>`, "gi");
  let depth = 0;
  let pos = startIdx;

  while (pos < html.length) {
    openRe.lastIndex = pos;
    closeRe.lastIndex = pos;
    const nextOpen = openRe.exec(html);
    const nextClose = closeRe.exec(html);
    if (!nextClose) break;

    if (nextOpen && nextOpen.index < nextClose.index) {
      depth += 1;
      pos = nextOpen.index + nextOpen[0].length;
    } else {
      depth -= 1;
      pos = nextClose.index + nextClose[0].length;
      if (depth <= 0) {
        return html.slice(startIdx, pos);
      }
    }
  }
  return html.slice(startIdx);
}

function cleanHtmlFragment(s: string): string {
  return s
    .replace(/<span[^>]*material-symbols[^>]*>[\s\S]*?<\/span>/gi, " ")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<\/(p|li|div|tr)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/\b(expand_more|psychology|info|lightbulb|warning|help|quiz)\b/g, "")
    .replace(/^\s*(Flashcard|Question|FAQ)\s*:\s*/i, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function extractFlashcardsFromHtml(html: string) {
  const cards: Array<{ front: string; back: string; type: string }> = [];
  const startRegex =
    /<(details|div)\b[^>]*data-callout="(flashcard|question|faq)"[^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = startRegex.exec(html)) !== null) {
    const tag = match[1].toLowerCase() as "details" | "div";
    const type = match[2].toLowerCase();
    const block = extractCalloutInnerBlock(html, match.index, tag);
    startRegex.lastIndex = match.index + block.length;

    const headerMatch = block.match(
      /<(?:summary|div)\b[^>]*class="[^"]*\bgf-callout-header\b[^"]*"[^>]*>([\s\S]*?)<\/(?:summary|div)>/i
    );
    const bodyStartMatch = block.match(
      /<div\b[^>]*class="[^"]*\bgf-callout-body\b[^"]*"[^>]*>/i
    );
    if (!headerMatch || !bodyStartMatch || bodyStartMatch.index === undefined) continue;

    const bodyStartIdx = bodyStartMatch.index + bodyStartMatch[0].length;
    const bodySlice = block.slice(
      bodyStartIdx,
      block.length - `</${tag}>`.length
    ).replace(/<\/div>\s*$/i, "");

    const front = cleanHtmlFragment(headerMatch[1]);
    const back = cleanHtmlFragment(bodySlice);
    if (front && back) cards.push({ front, back, type });
  }
  return cards;
}

async function inlineAuthenticatedImages(
  html: string,
  baseUrl: string,
  token: string | null
): Promise<string> {
  if (!token || !html.includes("/api/repos/")) return html;
  const imgSrcMatches = Array.from(
    html.matchAll(/<img[^>]+src="(\/api\/repos\/[^"]+)"/gi)
  );
  if (imgSrcMatches.length === 0) return html;

  const uniquePaths = Array.from(new Set(imgSrcMatches.map((m) => m[1])));
  let out = html;

  await Promise.all(
    uniquePaths.map(async (relSrc) => {
      try {
        const res = await fetch(`${baseUrl}${relSrc}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const blob = await res.blob();
        const dataUri = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () =>
            resolve(typeof reader.result === "string" ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
        if (dataUri) {
          out = out.split(`src="${relSrc}"`).join(`src="${dataUri}"`);
        }
      } catch {
        // leave original src as fallback
      }
    })
  );
  return out;
}

function buildQuizConfigs(frontmatter: Record<string, unknown>): NoteQuizConfig[] {
  const out: NoteQuizConfig[] = [];
  if (Array.isArray(frontmatter.quizzes)) {
    frontmatter.quizzes.forEach((raw, idx) => {
      if (!raw || typeof raw !== "object") return;
      const obj = raw as Record<string, unknown>;
      out.push({
        id: `quiz-${idx}`,
        title: String(obj.title || `Quiz ${idx + 1}`),
        subUnitIds: Array.isArray(obj.sub_unit_ids) ? obj.sub_unit_ids.map(String) : undefined,
        unitIds: Array.isArray(obj.unit_ids) ? obj.unit_ids.map(String) : undefined,
        exams: Array.isArray(obj.exam)
          ? obj.exam.map(String)
          : typeof obj.exam === "string"
            ? [obj.exam]
            : undefined,
        topics: Array.isArray(obj.topic)
          ? obj.topic.map(String)
          : typeof obj.topic === "string"
            ? [obj.topic]
            : undefined,
        tags: Array.isArray(obj.tags) ? obj.tags.map(String) : undefined,
        questionTypes: Array.isArray(obj.question_type)
          ? obj.question_type.map(String)
          : typeof obj.question_type === "string"
            ? [obj.question_type]
            : undefined,
        limit: typeof obj.limit === "number" ? obj.limit : undefined,
      });
    });
  }
  if (out.length === 0) {
    const subIds = Array.isArray(frontmatter.quiz_sub_unit_ids)
      ? frontmatter.quiz_sub_unit_ids.map(String)
      : [];
    const topics =
      typeof frontmatter.quiz_topic === "string" ? [frontmatter.quiz_topic] : [];
    const tags = Array.isArray(frontmatter.quiz_tags)
      ? frontmatter.quiz_tags.map(String)
      : [];
    if (subIds.length > 0 || topics.length > 0 || tags.length > 0) {
      out.push({
        id: "default-quiz",
        title: "Practice Quiz",
        subUnitIds: subIds.length ? subIds : undefined,
        topics: topics.length ? topics : undefined,
        tags: tags.length ? tags : undefined,
      });
    }
  }
  return out;
}

export default function NoteReaderScreen() {
  const params = useLocalSearchParams<{ repoSlug: string; path: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const webViewRef = useRef<WebView>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const {
    serverUrl,
    isOnline,
    readerPaper,
    setReaderPaper,
    readerFontSize,
    setReaderFontSize,
    showToast,
  } = useApp();

  const repoSlug = String(params.repoSlug || "");
  const notePath = String(params.path || "");

  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [htmlBody, setHtmlBody] = useState("");
  const [headings, setHeadings] = useState<HeadingItem[]>([]);
  const [frontmatter, setFrontmatter] = useState<Record<string, unknown>>({});
  const [bookmarked, setBookmarked] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareExpiryHours, setShareExpiryHours] = useState(168);
  const [sharePassword, setSharePassword] = useState("");
  const [shareResultUrl, setShareResultUrl] = useState<string | null>(null);
  const [quizCounts, setQuizCounts] = useState<Record<string, number>>({});
  const [prevNote, setPrevNote] = useState<{ path: string; name?: string; displayName?: string } | null>(null);
  const [nextNote, setNextNote] = useState<{ path: string; name?: string; displayName?: string } | null>(null);
  const [webHeight, setWebHeight] = useState(520);
  const [zoomDiagramSvg, setZoomDiagramSvg] = useState<string | null>(null);
  const [diagramZoom, setDiagramZoom] = useState(1);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onMessage = (ev: MessageEvent) => {
      try {
        const msg = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
        if (msg && typeof msg.pipNoteHeight === "number" && msg.pipNoteHeight > 100) {
          setWebHeight(msg.pipNoteHeight + 28);
        }
        if (msg && typeof msg.pipScrollY === "number") {
          scrollRef.current?.scrollTo({ y: Math.max(0, msg.pipScrollY + 46), animated: true });
        }
        if (msg && typeof msg.pipZoomSvg === "string" && msg.pipZoomSvg.length > 0) {
          setDiagramZoom(1);
          setZoomDiagramSvg(msg.pipZoomSvg);
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (!repoSlug || !notePath) return;
    (async () => {
      setLoading(true);
      try {
        if (isOnline) {
          const [res, token, base] = await Promise.all([
            fetchRenderedNote(repoSlug, notePath),
            getStoredToken(),
            getStoredServerUrl(),
          ]);
          const payload = res.note ?? res;
          const rawHtml = payload.html || "";
          const hydratedHtml = await inlineAuthenticatedImages(
            rawHtml,
            serverUrl || base,
            token
          );
          setTitle(payload.title || notePath.split("/").pop() || "Note");
          setHtmlBody(hydratedHtml);
          setHeadings(payload.headings || []);
          setFrontmatter(payload.frontmatter || {});
          setBookmarked(Boolean(res.isBookmarked));
          setCompleted(Boolean(res.progress?.completed));
          setPrevNote(res.prevNote ?? null);
          setNextNote(res.nextNote ?? null);
          return;
        }
      } catch {
        // Fallback to offline cache
      }
      const cached = await getOfflineNote(repoSlug, notePath);
      if (cached) {
        setTitle(cached.title);
        setHtmlBody(cached.html);
        setHeadings(JSON.parse(cached.headingsJson || "[]"));
        setFrontmatter(JSON.parse(cached.frontmatterJson || "{}"));
      }
      setLoading(false);
    })().finally(() => setLoading(false));
  }, [isOnline, notePath, repoSlug]);

  const flashcards = useMemo(() => extractFlashcardsFromHtml(htmlBody), [htmlBody]);
  const quizConfigs = useMemo(() => buildQuizConfigs(frontmatter), [frontmatter]);

  useEffect(() => {
    if (!isOnline || quizConfigs.length === 0) return;
    for (const qc of quizConfigs) {
      void queryQuizQuestionsApi({
        subUnitIds: qc.subUnitIds,
        unitIds: qc.unitIds,
        exams: qc.exams,
        topics: qc.topics,
        tags: qc.tags,
        questionTypes: qc.questionTypes,
        limit: 1,
      })
        .then((res) =>
          setQuizCounts((prev) => ({ ...prev, [qc.id]: res.totalAvailable }))
        )
        .catch(() => {});
    }
  }, [isOnline, quizConfigs]);

  const paper = READER_PAPER_THEMES[readerPaper];

  const fullHtmlDoc = useMemo(() => {
    const fixedHtml = htmlBody.replace(
      /src="\/api\//g,
      `src="${serverUrl}/api/`
    );
    return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;600;700&display=swap">
  <style>
    body {
      margin: 0;
      padding: 4px 16px 24px 16px;
      background: ${paper.bg};
      color: ${paper.text};
      font-family: Georgia, 'Noto Sans Bengali', serif;
      font-size: ${readerFontSize}px;
      line-height: 1.72;
      word-wrap: break-word;
    }
    .gf-mermaid-placeholder {
      position: relative;
      cursor: pointer;
      border: 1px solid ${paper.border};
      background: ${paper.cardBg};
      border-radius: 12px;
      padding: 12px;
      margin: 14px 0;
      overflow-x: auto;
    }
    .gf-mermaid-placeholder::after {
      content: "Tap to view & zoom";
      display: block;
      text-align: right;
      font-family: sans-serif;
      font-size: 11px;
      color: ${paper.muted};
      margin-top: 6px;
    }
    .gf-mermaid-placeholder svg {
      max-width: 100%;
      height: auto;
      display: block;
      margin: 0 auto;
    }
    .material-symbols-outlined {
      font-family: 'Material Symbols Outlined';
      font-weight: normal;
      font-style: normal;
      font-size: 18px;
      line-height: 1;
      display: inline-flex;
      vertical-align: middle;
    }
    h1, h2, h3, h4 { color: ${paper.text}; line-height: 1.3; margin-top: 1.4em; }
    a { color: ${paper.accent}; }
    mark, .gf-highlight { background: rgba(250, 204, 21, 0.36); color: inherit; padding: 1px 4px; border-radius: 4px; }
    pre, code { background: ${paper.codeBg}; border-radius: 8px; font-family: monospace; font-size: 0.88em; }
    pre { padding: 12px; overflow-x: auto; }
    table { border-collapse: collapse; width: 100%; display: block; overflow-x: auto; margin: 12px 0; }
    th, td { border: 1px solid ${paper.border}; padding: 6px 10px; text-align: left; }
    img { max-width: 100%; height: auto; border-radius: 10px; }
    blockquote { border-left: 3px solid ${paper.accent}; margin: 12px 0; padding-left: 12px; color: ${paper.muted}; }
    .gf-callout {
      border: 1px solid ${paper.border};
      background: ${paper.cardBg};
      border-radius: 12px;
      overflow: hidden;
      margin: 14px 0;
    }
    .gf-callout-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 14px;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 0.9em;
      font-weight: 700;
      list-style: none;
    }
    summary.gf-callout-header { cursor: pointer; }
    summary.gf-callout-header::-webkit-details-marker { display: none; }
    .gf-callout-title-wrap { display: inline-flex; align-items: center; gap: 6px; }
    .gf-callout-body {
      padding: 10px 14px 12px;
      border-top: 1px solid ${paper.border};
      background: ${paper.bg};
    }
    .gf-callout[data-callout="info"],
    .gf-callout[data-callout="note"],
    .gf-callout[data-callout="definition"] {
      border-color: rgba(79, 122, 101, 0.35);
      background: rgba(230, 240, 235, 0.55);
    }
    .gf-callout[data-callout="warning"],
    .gf-callout[data-callout="caution"] {
      border-color: rgba(217, 119, 6, 0.42);
      background: rgba(254, 243, 199, 0.65);
      color: #2B221D;
    }
    .gf-callout[data-callout="danger"],
    .gf-callout[data-callout="error"] {
      border-color: rgba(200, 75, 75, 0.4);
      background: rgba(252, 232, 232, 0.65);
      color: #2B221D;
    }
    .gf-callout[data-callout="tip"],
    .gf-callout[data-callout="important"] {
      border-color: rgba(217, 107, 67, 0.4);
      background: rgba(252, 236, 229, 0.65);
      color: #2B221D;
    }
    .gf-callout[data-callout="question"],
    .gf-callout[data-callout="faq"],
    .gf-callout[data-callout="example"] {
      border-color: rgba(229, 159, 60, 0.4);
      background: rgba(253, 243, 220, 0.65);
      color: #2B221D;
    }
    .gf-callout[data-callout="flashcard"] {
      display: none;
    }
  </style>
</head>
<body>
  ${fixedHtml}
  <script src="https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"></script>
  <script>
    (function(){
      function decodeUtf8Base64(b64) {
        var bin = atob(b64);
        var bytes = new Uint8Array(bin.length);
        for (var j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
        return new TextDecoder('utf-8').decode(bytes);
      }
      function emitZoom(svgHtml) {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ pipZoomSvg: svgHtml }));
        }
        if (window.parent && window.parent !== window) {
          window.parent.postMessage(JSON.stringify({ pipZoomSvg: svgHtml }), '*');
        }
      }
      if (window.mermaid) {
        mermaid.initialize({
          startOnLoad: false,
          theme: '${readerPaper === "dark" ? "dark" : "neutral"}',
          flowchart: { htmlLabels: true },
          themeVariables: { fontFamily: "'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, sans-serif" }
        });
        (async function() {
          if (document.fonts && document.fonts.ready) {
            try { await document.fonts.ready; } catch (e) {}
          }
          var nodes = document.querySelectorAll('.gf-mermaid-placeholder[data-mermaid-b64]');
          for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            try {
              var code = decodeUtf8Base64(el.getAttribute('data-mermaid-b64'));
              var rendered = await mermaid.render('m_' + i, code);
              el.innerHTML = rendered.svg;
              el.addEventListener('click', (function(container) {
                return function() {
                  var svgEl = container.querySelector('svg');
                  emitZoom(svgEl ? svgEl.outerHTML : container.innerHTML);
                };
              })(el));
            } catch (e) {}
          }
          sendHeight();
        })();
      }
      function sendHeight() {
        var h = document.body.scrollHeight;
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ height: h }));
        }
        if (window.parent && window.parent !== window) {
          window.parent.postMessage(JSON.stringify({ pipNoteHeight: h }), '*');
        }
      }
      window.addEventListener('message', function(ev) {
        try {
          var data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
          if (data && data.scrollToId) {
            var target = document.getElementById(data.scrollToId);
            if (target) {
              var top = target.getBoundingClientRect().top + window.scrollY;
              if (window.parent && window.parent !== window) {
                window.parent.postMessage(JSON.stringify({ pipScrollY: top }), '*');
              }
            }
          }
        } catch (e) {}
      });
      window.addEventListener('load', sendHeight);
      setTimeout(sendHeight, 350);
      setTimeout(sendHeight, 1200);
    })();
  </script>
</body>
</html>`;
  }, [htmlBody, paper, readerFontSize, readerPaper, serverUrl]);

  const handleToggleComplete = async () => {
    const next = !completed;
    setCompleted(next);
    try {
      await saveNoteProgress({
        repoSlug,
        path: notePath,
        completed: next,
        scrollPercent: next ? 100 : 50,
      });
      showToast(next ? "Marked note completed" : "Marked in progress");
    } catch {
      showToast("Saved locally (will sync online)");
    }
  };

  const handleToggleBookmark = async () => {
    const next = !bookmarked;
    setBookmarked(next);
    try {
      await toggleNoteBookmark(repoSlug, notePath, !next);
      showToast(next ? "Added bookmark" : "Removed bookmark");
    } catch {
      setBookmarked(!next);
    }
  };

  const handleCreateShare = async () => {
    try {
      const res = await createShareLinkApi({
        repoSlug,
        path: notePath,
        expiresHours: shareExpiryHours,
        password: sharePassword.trim() || undefined,
      });
      const base = serverUrl || (await getStoredServerUrl());
      const pathPart = res.share.sharePath.startsWith("/")
        ? res.share.sharePath
        : `/${res.share.sharePath}`;
      setShareResultUrl(`${base}${pathPart}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Share failed");
    }
  };

  const launchEmbeddedQuiz = async (qc: NoteQuizConfig) => {
    try {
      const res = await queryQuizQuestionsApi({
        subUnitIds: qc.subUnitIds,
        unitIds: qc.unitIds,
        exams: qc.exams,
        topics: qc.topics,
        tags: qc.tags,
        questionTypes: qc.questionTypes,
        limit: qc.limit || 50,
        shuffle: true,
      });
      if (!res.questions.length) {
        const fb = await startPracticeSessionApi({
          selections: [{ repoSlug, path: notePath }],
          questionCount: qc.limit || 50,
          shuffle: true,
        });
        router.push({
          pathname: "/test-runner",
          params: {
            session: JSON.stringify({
              mode: "instant_quiz",
              durationMinutes: null,
              negativeMarking: 0,
              questions: fb.questions,
              selectedNotes: [{ repoSlug, path: notePath, title }],
            }),
          },
        });
        return;
      }
      router.push({
        pathname: "/test-runner",
        params: {
          session: JSON.stringify({
            mode: "instant_quiz",
            durationMinutes: null,
            negativeMarking: 0,
            questions: res.questions,
            selectedNotes: [{ repoSlug, path: notePath, title }],
          }),
        },
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not load quiz");
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: paper.bg }}>
      {/* Reader Header */}
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 8) + 4, backgroundColor: paper.bg, borderBottomColor: paper.border }]}>
        <SpringPressable onPress={() => router.back()} style={styles.iconBtn}>
          <MaterialCommunityIcons name="arrow-left" size={20} color={paper.text} />
        </SpringPressable>
        <Text style={[styles.topPath, { color: paper.muted }]} numberOfLines={1}>
          {notePath}
        </Text>
        <View style={styles.topActions}>
          <SpringPressable onPress={() => setReaderFontSize(-1)} style={styles.miniBtn}>
            <Text style={[styles.miniBtnTxt, { color: paper.text }]}>A-</Text>
          </SpringPressable>
          <SpringPressable onPress={() => setReaderFontSize(1)} style={styles.miniBtn}>
            <Text style={[styles.miniBtnTxt, { color: paper.text }]}>A+</Text>
          </SpringPressable>
          <SpringPressable
            onPress={() => {
              const order: ReaderPaperMode[] = ["vellum", "sepia", "dark"];
              setReaderPaper(order[(order.indexOf(readerPaper) + 1) % order.length]);
            }}
            style={styles.miniBtn}
          >
            <MaterialCommunityIcons name="theme-light-dark" size={16} color={paper.text} />
          </SpringPressable>
          <SpringPressable onPress={() => void handleToggleBookmark()} style={styles.miniBtn}>
            <MaterialCommunityIcons
              name={bookmarked ? "star" : "star-outline"}
              size={18}
              color={bookmarked ? COLORS.tertiary : paper.text}
            />
          </SpringPressable>
          <SpringPressable onPress={() => setShareOpen(true)} style={styles.miniBtn}>
            <MaterialCommunityIcons name="share-variant-outline" size={17} color={paper.text} />
          </SpringPressable>
        </View>
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: 40, flex: 1 }} />
      ) : (
        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 32 }}>
          <View style={{ paddingHorizontal: 16, paddingTop: 14 }}>
            <Text style={[styles.noteTitle, { color: paper.text }]}>{title}</Text>
          </View>

          {Platform.OS === "web" ? (
            React.createElement("iframe", {
              ref: (el: HTMLIFrameElement | null) => {
                iframeRef.current = el;
              },
              srcDoc: fullHtmlDoc,
              style: {
                width: "100%",
                height: webHeight,
                border: "none",
                backgroundColor: paper.bg,
              },
            })
          ) : (
            <SafeWebView
              ref={webViewRef}
              originWhitelist={["*"]}
              source={{ html: fullHtmlDoc }}
              style={{ width: "100%", height: webHeight, backgroundColor: paper.bg }}
              scrollEnabled={false}
              onMessage={(e: WebViewMessageEvent) => {
                try {
                  const msg = JSON.parse(e.nativeEvent.data);
                  if (typeof msg.height === "number" && msg.height > 100) {
                    setWebHeight(msg.height + 24);
                  }
                  if (typeof msg.pipScrollY === "number") {
                    scrollRef.current?.scrollTo({
                      y: Math.max(0, msg.pipScrollY + 46),
                      animated: true,
                    });
                  }
                  if (typeof msg.pipZoomSvg === "string" && msg.pipZoomSvg.length > 0) {
                    setDiagramZoom(1);
                    setZoomDiagramSvg(msg.pipZoomSvg);
                  }
                } catch {
                  // ignore
                }
              }}
            />
          )}

          {/* Interactive 3D Flashcards */}
          {flashcards.length > 0 && (
            <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
              <Text style={[styles.sectionHead, { color: paper.text }]}>
                Active Recall Flashcards ({flashcards.length})
              </Text>
              {flashcards.map((fc, idx) => (
                <FlipFlashcard3D
                  key={idx}
                  front={fc.front}
                  back={fc.back}
                  calloutType={fc.type}
                />
              ))}
            </View>
          )}

          {/* Distinct Multi-Source Note Quizzes */}
          {quizConfigs.length > 0 && (
            <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 10 }}>
              <Text style={[styles.sectionHead, { color: paper.text }]}>
                Note Practice Quizzes
              </Text>
              {quizConfigs.map((qc) => (
                <SpringPressable
                  key={qc.id}
                  onPress={() => void launchEmbeddedQuiz(qc)}
                  style={styles.quizCard}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.quizCardTitle}>{qc.title}</Text>
                    <Text style={styles.quizCardSub}>
                      {quizCounts[qc.id] !== undefined
                        ? `${quizCounts[qc.id]} MCQs available`
                        : "Tap to launch instant quiz"}
                    </Text>
                  </View>
                  <View style={styles.quizStartChip}>
                    <Text style={styles.quizStartTxt}>Start →</Text>
                  </View>
                </SpringPressable>
              ))}
            </View>
          )}
        </ScrollView>
      )}

      {/* Bottom Navigation Dock: Prev Note · Contents · Mark Read · Next Note */}
      <View
        style={[
          styles.bottomDock,
          {
            paddingBottom: Math.max(insets.bottom, 8) + 6,
            backgroundColor: paper.cardBg,
            borderTopColor: paper.border,
          },
        ]}
      >
        <SpringPressable
          disabled={!prevNote}
          onPress={() =>
            prevNote &&
            router.replace({
              pathname: "/note",
              params: { repoSlug, path: prevNote.path },
            })
          }
          style={[styles.dockBtn, { flex: 0.78 }]}
        >
          <MaterialCommunityIcons name="chevron-left" size={16} color={paper.text} />
          <Text style={[styles.dockBtnTxt, { color: paper.text }]} numberOfLines={1}>
            Prev
          </Text>
        </SpringPressable>

        <SpringPressable onPress={() => setTocOpen(true)} style={[styles.dockBtn, { flex: 1.35 }]}>
          <MaterialCommunityIcons name="format-list-bulleted" size={15} color={paper.accent} />
          <Text style={[styles.dockBtnTxt, { color: paper.text }]} numberOfLines={1}>
            Contents ({headings.length})
          </Text>
        </SpringPressable>

        <SpringPressable
          onPress={() => void handleToggleComplete()}
          style={[
            styles.dockBtn,
            { flex: 1.15 },
            completed && { backgroundColor: COLORS.secondarySoft, borderColor: COLORS.secondary },
          ]}
        >
          <MaterialCommunityIcons
            name={completed ? "check-circle" : "check-circle-outline"}
            size={15}
            color={completed ? COLORS.secondaryDeep : paper.muted}
          />
          <Text
            style={[
              styles.dockBtnTxt,
              { color: completed ? COLORS.secondaryDeep : paper.text },
            ]}
            numberOfLines={1}
          >
            {completed ? "Done" : "Mark Read"}
          </Text>
        </SpringPressable>

        <SpringPressable
          disabled={!nextNote}
          onPress={() =>
            nextNote &&
            router.replace({
              pathname: "/note",
              params: { repoSlug, path: nextNote.path },
            })
          }
          style={[styles.dockBtn, { flex: 0.78 }]}
        >
          <Text style={[styles.dockBtnTxt, { color: paper.text }]} numberOfLines={1}>
            Next
          </Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={paper.text} />
        </SpringPressable>
      </View>

      {/* ToC Modal */}
      <Modal visible={tocOpen} transparent animationType="fade" onRequestClose={() => setTocOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setTocOpen(false)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Table of Contents</Text>
            <ScrollView style={{ maxHeight: 340 }}>
              {headings.map((h) => (
                <SpringPressable
                  key={h.id}
                  onPress={() => {
                    setTocOpen(false);
                    if (Platform.OS === "web") {
                      iframeRef.current?.contentWindow?.postMessage(
                        JSON.stringify({ scrollToId: h.id }),
                        "*"
                      );
                    } else {
                      webViewRef.current?.injectJavaScript(
                        `(function(){ var el = document.getElementById(${JSON.stringify(h.id)}); if (el && window.ReactNativeWebView) { window.ReactNativeWebView.postMessage(JSON.stringify({ pipScrollY: el.getBoundingClientRect().top + window.scrollY })); } })(); true;`
                      );
                    }
                  }}
                  style={{ paddingVertical: 8, paddingLeft: Math.max(0, h.level - 1) * 12 }}
                >
                  <Text style={styles.tocItem}>{h.text}</Text>
                </SpringPressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Interactive Diagram Zoom Viewer Modal */}
      <Modal
        visible={Boolean(zoomDiagramSvg)}
        transparent={false}
        animationType="fade"
        onRequestClose={() => setZoomDiagramSvg(null)}
      >
        <View style={{ flex: 1, backgroundColor: paper.bg }}>
          <View
            style={[
              styles.topBar,
              {
                paddingTop: Math.max(insets.top, 8) + 4,
                backgroundColor: paper.cardBg,
                borderBottomColor: paper.border,
              },
            ]}
          >
            <Text style={[styles.sectionHead, { flex: 1, color: paper.text, fontSize: 16 }]}>
              Diagram Viewer
            </Text>
            <SpringPressable
              onPress={() => setDiagramZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              style={styles.miniBtn}
            >
              <Text style={[styles.miniBtnTxt, { color: paper.text }]}>-</Text>
            </SpringPressable>
            <Text style={[styles.miniBtnTxt, { color: paper.muted, paddingHorizontal: 4 }]}>
              {Math.round(diagramZoom * 100)}%
            </Text>
            <SpringPressable
              onPress={() => setDiagramZoom((z) => Math.min(3.5, Number((z + 0.25).toFixed(2))))}
              style={styles.miniBtn}
            >
              <Text style={[styles.miniBtnTxt, { color: paper.text }]}>+</Text>
            </SpringPressable>
            <SpringPressable onPress={() => setDiagramZoom(1)} style={styles.miniBtn}>
              <Text style={[styles.miniBtnTxt, { color: paper.accent }]}>Reset</Text>
            </SpringPressable>
            <SpringPressable onPress={() => setZoomDiagramSvg(null)} style={styles.iconBtn}>
              <MaterialCommunityIcons name="close" size={22} color={paper.text} />
            </SpringPressable>
          </View>

          {(() => {
            const zoomHtml = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;600;700&display=swap"><style>html,body{margin:0;padding:16px;background:${paper.bg};min-height:100%;font-family:'Noto Sans Bengali',sans-serif;}.wrap{transform:scale(${diagramZoom});transform-origin:top left;display:inline-block;}svg{max-width:none !important;height:auto !important;}</style></head><body><div class="wrap">${zoomDiagramSvg || ""}</div></body></html>`;
            return Platform.OS === "web" ? (
              React.createElement("iframe", {
                srcDoc: zoomHtml,
                style: { flex: 1, width: "100%", height: "100%", border: "none", backgroundColor: paper.bg },
              })
            ) : (
              <SafeWebView
                originWhitelist={["*"]}
                source={{ html: zoomHtml }}
                style={{ flex: 1, backgroundColor: paper.bg }}
                scalesPageToFit
              />
            );
          })()}
        </View>
      </Modal>

      {/* Expiring Single-Note Share Modal (Opened from Reader Share Icon) */}
      <Modal visible={shareOpen} transparent animationType="fade" onRequestClose={() => setShareOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setShareOpen(false)}>
          <Pressable style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Share Note Link</Text>
            <Text style={styles.shareSub}>
              Create an expiring link with optional password protection.
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {[
                [24, "24h"],
                [168, "7d"],
                [720, "30d"],
              ].map(([hrs, lbl]) => (
                <SpringPressable
                  key={hrs}
                  onPress={() => setShareExpiryHours(Number(hrs))}
                  style={[
                    styles.expChip,
                    shareExpiryHours === hrs && { backgroundColor: COLORS.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.expChipTxt,
                      shareExpiryHours === hrs && { color: COLORS.onPrimary },
                    ]}
                  >
                    {lbl}
                  </Text>
                </SpringPressable>
              ))}
            </View>
            <TextInput
              secureTextEntry
              value={sharePassword}
              onChangeText={setSharePassword}
              placeholder="Optional password..."
              placeholderTextColor={COLORS.textMuted}
              style={styles.shareInput}
            />
            {shareResultUrl ? (
              <SpringPressable
                onPress={() => void Share.share({ message: shareResultUrl })}
                style={styles.shareResultBox}
              >
                <Text style={styles.shareUrl}>{shareResultUrl}</Text>
                <Text style={styles.shareTap}>Tap to share via system sheet</Text>
              </SpringPressable>
            ) : (
              <SpringPressable onPress={() => void handleCreateShare()} style={styles.shareBtn}>
                <Text style={styles.shareBtnTxt}>Generate Expiring Link</Text>
              </SpringPressable>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  iconBtn: {
    padding: 6,
  },
  topPath: {
    flex: 1,
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
  },
  topActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  miniBtn: {
    paddingHorizontal: 7,
    paddingVertical: 6,
    borderRadius: 8,
  },
  miniBtnTxt: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
  },
  bottomDock: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  dockBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  dockBtnTxt: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 11,
  },
  noteTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 24,
    lineHeight: 30,
    marginBottom: 8,
  },
  sectionHead: {
    fontFamily: FONTS.serifBold,
    fontSize: 18,
  },
  quizCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    borderRadius: RADII.lg,
    padding: 14,
    ...SHADOWS.subtle,
  },
  quizCardTitle: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  quizCardSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  quizStartChip: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.md,
  },
  quizStartTxt: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    color: COLORS.onPrimary,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(43, 34, 29, 0.45)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: COLORS.canvas,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 34,
    gap: 12,
  },
  modalTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 18,
    color: COLORS.textPrimary,
  },
  tocItem: {
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  shareSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  expChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceLow,
  },
  expChipTxt: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    color: COLORS.textPrimary,
  },
  shareInput: {
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  shareBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADII.md,
    paddingVertical: 12,
    alignItems: "center",
  },
  shareBtnTxt: {
    fontFamily: FONTS.sansBold,
    fontSize: 14,
    color: COLORS.onPrimary,
  },
  shareResultBox: {
    backgroundColor: COLORS.secondarySoft,
    borderRadius: RADII.md,
    padding: 12,
    gap: 4,
  },
  shareUrl: {
    fontFamily: FONTS.monoMedium,
    fontSize: 12,
    color: COLORS.secondaryDeep,
  },
  shareTap: {
    fontFamily: FONTS.sansRegular,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
});
