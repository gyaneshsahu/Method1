import { fetchYouTubeMetadata } from "./youtube.js";

const MAX_QUERY_ATTEMPTS = 4;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "this",
  "that",
  "your",
  "shorts",
  "youtube",
  "live",
  "share",
  "comments",
  "subscribe",
  "subscriptions",
  "home"
]);

function compactSpaces(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

export function normalizeForSearch(value) {
  return compactSpaces(
    String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\p{L}\p{N}@\s]/gu, " ")
      .toLowerCase()
  );
}

function cleanSearchPhrase(value) {
  return compactSpaces(
    String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\p{L}\p{N}@\s]/gu, " ")
  );
}

function tokens(value) {
  return normalizeForSearch(value)
    .split(" ")
    .filter((token) => token.length > 2 && !STOP_WORDS.has(token));
}

function dedupe(values) {
  const seen = new Set();
  return values.filter((value) => {
    const normalized = normalizeForSearch(value);
    if (!normalized || seen.has(normalized)) {
      return false;
    }
    seen.add(normalized);
    return true;
  });
}

function handleWithoutAt(handle) {
  return String(handle || "").replace(/^@/, "").trim();
}

function handleToCreatorName(handle) {
  return handleWithoutAt(handle)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[._-]+/g, " ")
    .trim();
}

export function generateSpellingVariants(value) {
  const clean = cleanSearchPhrase(value);
  if (!clean) {
    return [];
  }

  const variants = new Set([clean]);
  const addReplacement = (pattern, replacements) => {
    for (const current of Array.from(variants)) {
      if (pattern.test(current)) {
        for (const replacement of replacements) {
          variants.add(current.replace(pattern, replacement));
        }
      }
    }
  };

  addReplacement(/masterstoke/gi, ["Masterstroke"]);
  addReplacement(/modihhji/gi, ["Modiji", "Modi ji"]);

  return Array.from(variants);
}

function quoted(value) {
  const clean = cleanSearchPhrase(value);
  return clean ? `"${clean}"` : "";
}

function importantKeyword(...values) {
  const words = values.flatMap((value) => tokens(value));
  return words.sort((a, b) => b.length - a.length)[0] || "";
}

export function buildShortsSearchQueries(extraction = {}) {
  const creatorHandle = extraction.creatorHandle || extraction.channelHandle || "";
  const creator = cleanSearchPhrase(handleWithoutAt(creatorHandle) || extraction.creatorName || extraction.channelName);
  const bottomVariants = generateSpellingVariants(extraction.bottomCaption);
  const topicVariants = generateSpellingVariants(extraction.topicText);
  const bottom = bottomVariants[0] || "";
  const bottomCorrected = bottomVariants.find((variant) => variant !== bottom) || bottom;
  const topic = topicVariants[0] || "";
  const topicCorrected = topicVariants.find((variant) => variant !== topic) || topic;
  const keyword = importantKeyword(extraction.topicText, extraction.bottomCaption, extraction.audioOrSeriesText);

  return dedupe([
    bottom && creator ? `${quoted(bottomCorrected)} "${creator}"` : "",
    topic && creator ? `${quoted(topicCorrected)} "${creator}"` : "",
    bottom ? `${quoted(bottomCorrected)} "youtube shorts"` : "",
    topic ? `${quoted(topicCorrected)} "youtube shorts"` : "",
    creator && keyword ? `"${creator}" "${keyword}"` : "",
    topic && creator ? `site:youtube.com/shorts ${quoted(topicCorrected)} "${creator}"` : "",
    creator ? `"${creator}" youtube shorts` : ""
  ]);
}

function buildNormalSearchQueries(extraction = {}) {
  const title = extraction.youtubeTitle || extraction.bottomCaption || extraction.topicText || "";
  const channel = extraction.channelName || extraction.channelHandle || extraction.creatorName || extraction.creatorHandle || "";
  return dedupe([
    title && channel ? `${quoted(title)} ${quoted(channel)}` : "",
    title ? quoted(title) : "",
    channel ? quoted(channel) : ""
  ]);
}

export function buildSearchQueries(extraction = {}) {
  if (extraction.screenType === "youtube_shorts") {
    return buildShortsSearchQueries(extraction);
  }
  return buildNormalSearchQueries(extraction);
}

function tokenOverlap(a, b) {
  const aTokens = new Set(tokens(a));
  const bTokens = new Set(tokens(b));
  if (!aTokens.size || !bTokens.size) {
    return 0;
  }

  let matches = 0;
  for (const token of aTokens) {
    if (bTokens.has(token)) {
      matches += 1;
    }
  }
  return matches / Math.max(aTokens.size, bTokens.size);
}

function compactKey(value) {
  return normalizeForSearch(value).replace(/\s+/g, "");
}

function phraseSimilarity(a, b) {
  const left = normalizeForSearch(a);
  const right = normalizeForSearch(b);
  if (!left || !right) {
    return 0;
  }
  if (right.includes(left) || left.includes(right)) {
    return 0.92;
  }
  return tokenOverlap(left, right);
}

function channelSimilarity(extraction, candidateChannel) {
  const creatorHandle = extraction.creatorHandle || extraction.channelHandle || "";
  const creatorName =
    extraction.creatorName || extraction.channelName || handleToCreatorName(creatorHandle);
  const handleName = handleToCreatorName(creatorHandle);
  const candidates = [creatorName, handleName, handleWithoutAt(creatorHandle)].filter(Boolean);
  const candidateCompact = compactKey(candidateChannel);

  let best = 0;
  for (const candidate of candidates) {
    if (compactKey(candidate) && compactKey(candidate) === candidateCompact) {
      best = Math.max(best, 1);
    } else {
      best = Math.max(best, tokenOverlap(candidate, candidateChannel));
    }
  }
  return best;
}

function titleSimilarity(extraction, candidateTitle) {
  const fields = [
    extraction.bottomCaption,
    extraction.topicText,
    extraction.youtubeTitle,
    extraction.audioOrSeriesText
  ].filter(Boolean);
  return Math.max(0, ...fields.map((field) => phraseSimilarity(field, candidateTitle)));
}

function visibleTextSimilarity(extraction, candidateText) {
  const ignored = new Set((extraction.ignoredUiText || []).map(normalizeForSearch));
  const usefulVisible = (extraction.visibleText || [])
    .filter((item) => !ignored.has(normalizeForSearch(item)))
    .join(" ");
  return tokenOverlap(usefulVisible, candidateText);
}

function parseDurationSeconds(duration = "") {
  const match = String(duration).match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) {
    return null;
  }
  const [, hours = "0", minutes = "0", seconds = "0"] = match;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

export function confidenceLabel(score) {
  if (score >= 0.75) {
    return "high";
  }
  if (score >= 0.5) {
    return "medium";
  }
  return "low";
}

export function scoreYouTubeCandidate(extraction, result, metadata = null) {
  const titleScore = titleSimilarity(extraction, result.title);
  const channelScore = channelSimilarity(extraction, result.channelTitle);
  const visibleTextScore = visibleTextSimilarity(
    extraction,
    `${result.title || ""} ${result.description || ""}`
  );
  const durationSeconds = metadata ? parseDurationSeconds(metadata.duration) : null;
  const shortsDurationScore =
    extraction.screenType === "youtube_shorts" && durationSeconds !== null && durationSeconds <= 60
      ? 1
      : 0;

  const score =
    extraction.screenType === "youtube_shorts"
      ? channelScore * 0.42 + titleScore * 0.38 + shortsDurationScore * 0.15 + visibleTextScore * 0.05
      : titleScore * 0.65 + channelScore * 0.25 + visibleTextScore * 0.1;

  const boostedScore =
    extraction.screenType === "youtube_shorts" &&
    channelScore >= 0.9 &&
    titleScore >= 0.25 &&
    shortsDurationScore
      ? Math.max(score, 0.78)
      : score;

  return {
    confidence: Math.min(0.99, Number(boostedScore.toFixed(2))),
    titleScore,
    channelScore,
    visibleTextScore,
    shortsDurationScore,
    durationSeconds
  };
}

async function searchYouTubeApi(query, { maxResults = 5 } = {}) {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    throw new Error("YOUTUBE_API_KEY is required for Method 2 YouTube search.");
  }

  const endpoint = new URL("https://www.googleapis.com/youtube/v3/search");
  endpoint.searchParams.set("part", "snippet");
  endpoint.searchParams.set("type", "video");
  endpoint.searchParams.set("maxResults", String(maxResults));
  endpoint.searchParams.set("q", query);
  endpoint.searchParams.set("key", apiKey);

  const response = await fetch(endpoint);
  if (!response.ok) {
    throw new Error(`YouTube search failed with status ${response.status}.`);
  }

  const payload = await response.json();
  return (payload.items || [])
    .map((item) => ({
      videoId: item.id?.videoId || "",
      title: item.snippet?.title || "",
      channelTitle: item.snippet?.channelTitle || "",
      publishedAt: item.snippet?.publishedAt || "",
      thumbnailUrl:
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url ||
        item.snippet?.thumbnails?.default?.url ||
        "",
      description: item.snippet?.description || ""
    }))
    .filter((item) => item.videoId);
}

export async function findYouTubeMatchesFromScreenshot(extraction, { logger } = {}) {
  const searchQueries = buildSearchQueries(extraction);
  const attemptedQueries = searchQueries.slice(0, MAX_QUERY_ATTEMPTS);
  logger?.log("youtube screenshot search attempted", {
    screenType: extraction.screenType,
    searchQueries,
    attemptedQueries
  });

  if (!attemptedQueries.length) {
    return {
      query: "",
      searchQueries,
      attemptedQueries,
      matches: [],
      rawResults: [],
      message:
        extraction.screenType === "youtube_shorts"
          ? "Could not confidently identify this Short."
          : "Could not identify the YouTube video from this screenshot."
    };
  }

  const dedupedResults = new Map();
  for (const query of attemptedQueries) {
    const results = await searchYouTubeApi(query, { maxResults: 5 });
    logger?.log("youtube screenshot query completed", {
      query,
      resultCount: results.length
    });
    for (const result of results) {
      const existing = dedupedResults.get(result.videoId);
      if (existing) {
        existing.matchedQueries.push(query);
      } else {
        dedupedResults.set(result.videoId, {
          ...result,
          matchedQueries: [query]
        });
      }
    }
  }

  const matches = [];
  for (const result of dedupedResults.values()) {
    let metadata = null;
    try {
      metadata = (await fetchYouTubeMetadata(result.videoId)).metadata;
    } catch {
      metadata = null;
    }

    const score = scoreYouTubeCandidate(extraction, result, metadata);
    matches.push({
      videoId: result.videoId,
      title: result.title,
      channelTitle: result.channelTitle,
      publishedAt: result.publishedAt,
      thumbnailUrl: result.thumbnailUrl,
      confidence: score.confidence,
      confidenceLabel: confidenceLabel(score.confidence),
      reason: `Channel ${Math.round(score.channelScore * 100)}%, title/caption ${Math.round(
        score.titleScore * 100
      )}%, Shorts duration ${Math.round(score.shortsDurationScore * 100)}%, visible text ${Math.round(
        score.visibleTextScore * 100
      )}%.`,
      scoreBreakdown: score,
      matchedQueries: result.matchedQueries,
      video: metadata
        ? {
            title: metadata.title,
            channelTitle: metadata.channelTitle,
            publishedAt: metadata.publishedAt,
            duration: metadata.duration
          }
        : null
    });
  }

  matches.sort((a, b) => b.confidence - a.confidence);
  const topMatches = matches.slice(0, 3);
  const rawResults = matches.slice(0, 5).map((match) => ({
    videoId: match.videoId,
    title: match.title,
    channelTitle: match.channelTitle,
    confidence: match.confidence,
    confidenceLabel: match.confidenceLabel,
    matchedQueries: match.matchedQueries,
    scoreBreakdown: match.scoreBreakdown
  }));
  logger?.log("youtube screenshot search completed", {
    screenType: extraction.screenType,
    attemptedQueries,
    rawResultCount: matches.length,
    matches: topMatches.length,
    topConfidence: topMatches[0]?.confidence || 0
  });

  return {
    query: attemptedQueries[0] || "",
    searchQueries,
    attemptedQueries,
    matches: topMatches,
    rawResults,
    message:
      topMatches.length || extraction.screenType !== "youtube_shorts"
        ? ""
        : "Could not confidently identify this Short."
  };
}
