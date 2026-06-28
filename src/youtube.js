const VALID_VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be"
]);

export class PublicError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.publicMessage = message;
    this.statusCode = statusCode;
  }
}

export function extractYouTubeVideoId(input) {
  if (typeof input !== "string" || !input.trim()) {
    return null;
  }

  const trimmed = input.trim();
  const candidate = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let url;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  let rawId = null;
  if (host === "youtu.be" || host === "www.youtu.be") {
    rawId = url.pathname.split("/").filter(Boolean)[0];
  } else if (url.pathname === "/watch") {
    rawId = url.searchParams.get("v");
  } else {
    const pathParts = url.pathname.split("/").filter(Boolean);
    if (["shorts", "embed", "live"].includes(pathParts[0])) {
      rawId = pathParts[1];
    }
  }

  if (!rawId) {
    return null;
  }

  const id = rawId.trim();
  return VALID_VIDEO_ID.test(id) ? id : null;
}

function mockVideoMetadata(videoId) {
  const fixtures = {
    jNQXAC9IVRw: {
      title: "Mock: Me at the zoo",
      description:
        "This mock metadata is used because no YouTube API key is configured. A short personal video at the zoo.",
      tags: ["zoo", "personal video"],
      categoryId: "22",
      duration: "PT19S"
    },
    "Ks-_Mh1QhMc": {
      title: "Mock: A 2012 study found body posture can affect stress hormones",
      description:
        "This mock metadata is used because no YouTube API key is configured. The description says a 2012 study measured hormone changes after two minutes of posture changes.",
      tags: ["science", "study", "2012"],
      categoryId: "27",
      duration: "PT21M03S"
    },
    ScMzIvxBSi4: {
      title: "Mock: Shorts claim that inflation rose 3 percent in 2024",
      description:
        "This mock metadata is used because no YouTube API key is configured. The short says inflation rose 3 percent in 2024.",
      tags: ["shorts", "inflation", "2024"],
      categoryId: "25",
      duration: "PT45S"
    }
  };
  const fixture = fixtures[videoId] || {
    title: "Mock: Global fuel prices reached record highs in 2024",
    description:
      "This mock metadata is used because no YouTube API key is configured. The description says fuel prices reached record highs in 2024 and the economy added 250,000 jobs in March.",
    tags: ["fuel prices", "economy", "2024"],
    categoryId: "25",
    duration: "PT4M20S"
  };

  return {
    videoId,
    title: fixture.title,
    description: fixture.description,
    channelTitle: "Exeon Prototype Channel",
    channelId: "mock-channel",
    publishedAt: "2024-04-01T12:00:00Z",
    thumbnails: {
      high: {
        url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      }
    },
    tags: fixture.tags,
    categoryId: fixture.categoryId,
    duration: fixture.duration,
    viewCount: "120000",
    likeCount: "4200",
    commentCount: "310",
    caption: "false",
    mock: true
  };
}

function normalizeYouTubeItem(item) {
  const snippet = item.snippet || {};
  const contentDetails = item.contentDetails || {};
  const statistics = item.statistics || {};

  return {
    videoId: item.id,
    title: snippet.title || "",
    description: snippet.description || "",
    channelTitle: snippet.channelTitle || "",
    channelId: snippet.channelId || "",
    publishedAt: snippet.publishedAt || "",
    thumbnails: snippet.thumbnails || {},
    tags: snippet.tags || [],
    categoryId: snippet.categoryId || "",
    duration: contentDetails.duration || "",
    viewCount: statistics.viewCount,
    likeCount: statistics.likeCount,
    commentCount: statistics.commentCount,
    caption: contentDetails.caption,
    mock: false
  };
}

export async function fetchYouTubeMetadata(videoId) {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    return {
      metadata: mockVideoMetadata(videoId),
      metadataAvailable: true,
      statusMessage: "YouTube API key not configured. Showing mock metadata.",
      usedMock: true
    };
  }

  const endpoint = new URL("https://www.googleapis.com/youtube/v3/videos");
  endpoint.searchParams.set("part", "snippet,contentDetails,statistics");
  endpoint.searchParams.set("id", videoId);
  endpoint.searchParams.set("key", apiKey);

  const response = await fetch(endpoint);
  if (!response.ok) {
    const detail = await response.text();
    throw new PublicError(
      `YouTube metadata could not be fetched. YouTube API returned ${response.status}.`,
      response.status === 403 ? 502 : 500
    );
  }

  const payload = await response.json();
  const item = payload.items?.[0];
  if (!item) {
    throw new PublicError("Video not found, private, deleted, or unavailable.", 404);
  }

  return {
    metadata: normalizeYouTubeItem(item),
    metadataAvailable: true,
    statusMessage: "Metadata available from YouTube Data API.",
    usedMock: false
  };
}

export function buildVideoSummary(metadata) {
  const thumbnailUrl =
    metadata.thumbnails?.maxres?.url ||
    metadata.thumbnails?.standard?.url ||
    metadata.thumbnails?.high?.url ||
    metadata.thumbnails?.medium?.url ||
    metadata.thumbnails?.default?.url ||
    `https://i.ytimg.com/vi/${metadata.videoId}/hqdefault.jpg`;

  return {
    title: metadata.title || "Untitled video",
    channelTitle: metadata.channelTitle || "Unknown channel",
    publishedAt: metadata.publishedAt || "",
    duration: metadata.duration || "",
    thumbnailUrl,
    descriptionPreview: (metadata.description || "").slice(0, 280)
  };
}
