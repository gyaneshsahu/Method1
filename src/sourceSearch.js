import {
  getCachedValue,
  setCachedValue,
  sourceSearchCacheKey,
  normalizeCacheText
} from "./cacheStore.js";

const SEARCH_CACHE = "source-search-cache.json";
const USER_AGENT =
  "Mozilla/5.0 (compatible; ExeonPrototype/0.1; +https://localhost)";

const TRUSTED_DOMAINS = [
  ".gov",
  ".edu",
  ".int",
  "reuters.com",
  "apnews.com",
  "bbc.com",
  "bbc.co.uk",
  "npr.org",
  "pbs.org",
  "who.int",
  "un.org",
  "worldbank.org",
  "imf.org",
  "oecd.org",
  "cdc.gov",
  "nih.gov",
  "fda.gov",
  "bls.gov",
  "bea.gov",
  "federalreserve.gov",
  "treasury.gov",
  "congress.gov",
  "whitehouse.gov",
  "nasa.gov",
  "noaa.gov",
  "ipcc.ch",
  "europa.eu",
  "ec.europa.eu",
  "ons.gov.uk",
  "bankofengland.co.uk"
];

const AVOID_DOMAINS = [
  "reddit.com",
  "quora.com",
  "medium.com",
  "substack.com",
  "blogspot.com",
  "wordpress.com",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "x.com",
  "twitter.com",
  "youtube.com",
  "youtu.be"
];

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function stripTags(value) {
  return decodeHtml(String(value || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function getHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function decodeDuckDuckGoUrl(value) {
  const decoded = decodeHtml(value);
  try {
    const url = decoded.startsWith("//") ? `https:${decoded}` : decoded;
    const parsed = new URL(url);
    if (parsed.hostname.includes("duckduckgo.com") && parsed.searchParams.get("uddg")) {
      return parsed.searchParams.get("uddg");
    }
    return url;
  } catch {
    return decoded;
  }
}

function sourceTrustScore(url) {
  const hostname = getHostname(url);
  if (!hostname || AVOID_DOMAINS.some((domain) => hostname.endsWith(domain))) {
    return -10;
  }

  if (hostname.endsWith(".gov") || hostname.endsWith(".edu") || hostname.endsWith(".int")) {
    return 100;
  }

  if (TRUSTED_DOMAINS.some((domain) => hostname.endsWith(domain))) {
    return 85;
  }

  return 35;
}

function dedupeCandidates(candidates) {
  const seen = new Set();
  return candidates.filter((candidate) => {
    const hostname = getHostname(candidate.url);
    const key = `${hostname}:${candidate.url.split("#")[0]}`;
    if (!hostname || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 10000);
  try {
    return await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
        ...(options.headers || {})
      },
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function searchDuckDuckGo(claimText) {
  const endpoint = new URL("https://duckduckgo.com/html/");
  endpoint.searchParams.set("q", claimText);
  const response = await fetchWithTimeout(endpoint, { timeoutMs: 12000 });
  if (!response.ok) {
    throw new Error(`DuckDuckGo search failed with ${response.status}.`);
  }

  const html = await response.text();
  const candidates = [];
  const resultRegex = /<div class="result[\s\S]*?<\/div>\s*<\/div>/g;
  const blocks = html.match(resultRegex) || [];
  for (const block of blocks) {
    const linkMatch = block.match(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!linkMatch) {
      continue;
    }

    const url = decodeDuckDuckGoUrl(linkMatch[1]);
    const snippetMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>|class="result__snippet"[^>]*>([\s\S]*?)<\/div>/);
    candidates.push({
      title: stripTags(linkMatch[2]),
      url,
      searchSnippet: stripTags(snippetMatch?.[1] || snippetMatch?.[2] || ""),
      trustScore: sourceTrustScore(url)
    });
  }

  return dedupeCandidates(candidates)
    .filter((candidate) => candidate.trustScore > 0)
    .sort((a, b) => b.trustScore - a.trustScore)
    .slice(0, 10);
}

function htmlToText(html) {
  return stripTags(
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
      .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
  );
}

function claimKeywords(claimText) {
  const stop = new Set(["that", "this", "with", "from", "have", "were", "will", "into", "about"]);
  return normalizeCacheText(claimText)
    .split(" ")
    .filter((word) => word.length > 3 && !stop.has(word))
    .slice(0, 12);
}

function evidenceSnippet(pageText, fallbackSnippet, claimText) {
  const text = pageText || fallbackSnippet || "";
  const lower = text.toLowerCase();
  const keywords = claimKeywords(claimText);
  let bestIndex = -1;

  for (const keyword of keywords) {
    const index = lower.indexOf(keyword);
    if (index !== -1 && (bestIndex === -1 || index < bestIndex)) {
      bestIndex = index;
    }
  }

  if (bestIndex === -1) {
    return text.slice(0, 900).trim();
  }

  const start = Math.max(0, bestIndex - 350);
  return text.slice(start, start + 1100).trim();
}

async function retrieveSource(candidate, claimText) {
  try {
    const response = await fetchWithTimeout(candidate.url, { timeoutMs: 10000 });
    const contentType = response.headers.get("content-type") || "";
    if (!response.ok || !contentType.includes("text/html")) {
      return {
        ...candidate,
        publisher: getHostname(candidate.url),
        snippet: candidate.searchSnippet,
        retrieved: false
      };
    }

    const html = await response.text();
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageText = htmlToText(html).slice(0, 80_000);
    return {
      ...candidate,
      title: candidate.title || stripTags(titleMatch?.[1] || ""),
      publisher: getHostname(candidate.url),
      snippet: evidenceSnippet(pageText, candidate.searchSnippet, claimText),
      retrieved: true
    };
  } catch {
    return {
      ...candidate,
      publisher: getHostname(candidate.url),
      snippet: candidate.searchSnippet,
      retrieved: false
    };
  }
}

export async function searchTrustedSources(claimText, { maxSources = 5, logger } = {}) {
  const cacheKey = sourceSearchCacheKey(claimText);
  const cached = await getCachedValue(SEARCH_CACHE, cacheKey);
  if (cached) {
    logger?.log("source search cache hit", {
      sourceSearchesPerformed: 0,
      sourcesRetrieved: cached.value.sources?.length || 0
    });
    return { ...cached.value, cacheHit: true };
  }

  logger?.log("source search performed", { claim: claimText });
  const candidates = await searchDuckDuckGo(claimText);
  const trustedCandidates = candidates.filter((candidate) => candidate.trustScore >= 35);
  const retrieved = [];

  for (const candidate of trustedCandidates) {
    const source = await retrieveSource(candidate, claimText);
    if (source.snippet) {
      retrieved.push(source);
    }
    if (retrieved.length >= maxSources) {
      break;
    }
  }

  const value = {
    provider: "duckduckgo_html",
    sources: retrieved.slice(0, maxSources)
  };
  await setCachedValue(SEARCH_CACHE, cacheKey, value);
  logger?.log("sources retrieved", {
    sourceSearchesPerformed: 1,
    sourcesRetrieved: value.sources.length
  });
  return { ...value, cacheHit: false };
}

