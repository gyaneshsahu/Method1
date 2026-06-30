import { fetchYouTubeMetadata } from "./youtube.js";

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&amp;/g, "&")
    .replace(/[^a-z0-9\s@]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(value) {
  return normalizeText(value)
    .split(" ")
    .filter((token) => token.length > 2);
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

function titleSimilarity(extractedTitle, candidateTitle) {
  const extracted = normalizeText(extractedTitle);
  const candidate = normalizeText(candidateTitle);
  if (!extracted || !candidate) {
    return 0;
  }

  if (candidate.includes(extracted) || extracted.includes(candidate)) {
    return 0.92;
  }

  return tokenOverlap(extracted, candidate);
}

function channelSimilarity(extracted, handle, candidateChannel) {
  const channelBits = [extracted, handle].filter(Boolean).join(" ");
  if (!channelBits) {
    return 0;
  }
  return Math.max(tokenOverlap(channelBits, candidateChannel), normalizeText(channelBits) === normalizeText(candidateChannel) ? 1 : 0);
}

function confidenceLabel(score) {
  if (score >= 0.78) {
    return "high";
  }
  if (score >= 0.48) {
    return "medium";
  }
  return "low";
}

function buildQuery(extraction) {
  return [extraction.youtubeTitle, extraction.channelName || extraction.channelHandle]
    .filter(Boolean)
    .join(" ")
    .trim();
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
  const query = buildQuery(extraction);
  logger?.log("youtube screenshot search attempted", { query });

  if (!query) {
    return {
      query,
      matches: [],
      message: "Could not identify the YouTube video from this screenshot."
    };
  }

  const searchResults = await searchYouTubeApi(query, { maxResults: 5 });
  const matches = [];

  for (const result of searchResults) {
    let metadata = null;
    try {
      metadata = (await fetchYouTubeMetadata(result.videoId)).metadata;
    } catch {
      metadata = null;
    }

    const titleScore = titleSimilarity(extraction.youtubeTitle, result.title);
    const channelScore = channelSimilarity(
      extraction.channelName,
      extraction.channelHandle,
      result.channelTitle
    );
    const visibleTextScore = tokenOverlap((extraction.visibleText || []).join(" "), `${result.title} ${result.description}`);
    const score = Math.min(
      0.99,
      Number((titleScore * 0.65 + channelScore * 0.25 + visibleTextScore * 0.1).toFixed(2))
    );

    matches.push({
      videoId: result.videoId,
      title: result.title,
      channelTitle: result.channelTitle,
      publishedAt: result.publishedAt,
      thumbnailUrl: result.thumbnailUrl,
      confidence: score,
      confidenceLabel: confidenceLabel(score),
      reason: `Title similarity ${Math.round(titleScore * 100)}%, channel similarity ${Math.round(
        channelScore * 100
      )}%, visible text similarity ${Math.round(visibleTextScore * 100)}%.`,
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
  logger?.log("youtube screenshot search completed", {
    query,
    matches: topMatches.length,
    topConfidence: topMatches[0]?.confidence || 0
  });

  return {
    query,
    matches: topMatches,
    message: topMatches.length ? "" : "Could not identify the YouTube video from this screenshot."
  };
}

