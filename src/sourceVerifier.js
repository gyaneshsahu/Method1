import {
  getCachedValue,
  setCachedValue,
  verificationCacheKey
} from "./cacheStore.js";
import { createJsonResponse, hasOpenAIKey } from "./openaiClient.js";
import { searchTrustedSources } from "./sourceSearch.js";

const VERIFICATION_CACHE = "verification-cache.json";

const VERDICT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "verdict",
    "color",
    "confidence",
    "explanation",
    "supportingSourceIds",
    "contradictingSourceIds",
    "evidenceQuality"
  ],
  properties: {
    verdict: {
      type: "string",
      enum: [
        "Supported",
        "False",
        "Misleading",
        "Missing context",
        "Unverified",
        "Opinion / not checkable"
      ]
    },
    color: { type: "string", enum: ["red", "yellow", "green", "gray"] },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    explanation: { type: "string" },
    supportingSourceIds: {
      type: "array",
      items: { type: "string" }
    },
    contradictingSourceIds: {
      type: "array",
      items: { type: "string" }
    },
    evidenceQuality: { type: "string", enum: ["strong", "medium", "weak", "insufficient"] }
  }
};

function classifyFactCheckVerdict(text = "") {
  const lower = text.toLowerCase();
  if (/(false|incorrect|pants on fire|fake|fabricated)/.test(lower)) {
    return { verdict: "False", color: "red" };
  }
  if (/(misleading|mostly false|half true|missing context|needs context)/.test(lower)) {
    return { verdict: "Misleading", color: "yellow" };
  }
  if (/(true|correct|accurate|supported)/.test(lower)) {
    return { verdict: "Supported", color: "green" };
  }
  return { verdict: "Unverified", color: "gray" };
}

function toDisplaySource(source, index) {
  return {
    id: source.id || `S${index + 1}`,
    title: source.title || source.publisher || source.url,
    publisher: source.publisher || "",
    url: source.url,
    snippet: source.snippet || source.searchSnippet || ""
  };
}

function skippedResult(reason) {
  return {
    status: "skipped",
    method: "not_verified",
    verdict: "Unverified",
    color: "gray",
    explanation: reason,
    sources: [],
    resultSource: "not_verified"
  };
}

function noOpenAIResult(sources) {
  return {
    status: "source_verified",
    method: "source_based",
    verdict: "Unverified",
    color: "gray",
    explanation:
      "Sources were retrieved, but final evidence comparison needs OPENAI_API_KEY and could not be completed.",
    sources,
    resultSource: "source-based verification"
  };
}

async function compareClaimToSources(claim, sources) {
  if (!hasOpenAIKey()) {
    return noOpenAIResult(sources);
  }

  const evidence = sources.map((source, index) => ({
    id: source.id,
    title: source.title,
    publisher: source.publisher,
    url: source.url,
    snippet: source.snippet.slice(0, 1600)
  }));
  const input = JSON.stringify(
    {
      claim: claim.claim,
      sourceType: claim.sourceType,
      evidence
    },
    null,
    2
  );
  const instructions = [
    "You are verifying one claim using only the retrieved evidence snippets provided by the app.",
    "Do not use your own knowledge, memory, training data, or assumptions.",
    "If the snippets do not directly support or refute the claim, choose Unverified.",
    "Use Missing context when the claim is partly supported but omits important qualifying facts.",
    "Use Misleading when wording creates a materially wrong impression even if some detail is technically true.",
    "Use Opinion / not checkable for subjective or vague claims.",
    "Return strict JSON matching the schema."
  ].join(" ");

  const result = await createJsonResponse({
    instructions,
    input,
    schema: VERDICT_SCHEMA,
    schemaName: "source_based_claim_verdict",
    model: process.env.OPENAI_VERIFY_MODEL || "gpt-5.4",
    fallbackModel: process.env.OPENAI_CLAIM_MODEL || "gpt-4.1-mini",
    maxOutputTokens: 1000
  });

  return {
    status: "source_verified",
    method: "source_based",
    verdict: result.data.verdict,
    color: result.data.color,
    confidence: result.data.confidence,
    explanation: result.data.explanation,
    evidenceQuality: result.data.evidenceQuality,
    supportingSourceIds: result.data.supportingSourceIds,
    contradictingSourceIds: result.data.contradictingSourceIds,
    sources,
    resultSource: "source-based verification",
    costs: [result.cost]
  };
}

export async function verifyClaim({ claim, videoId, googleFactCheck, logger }) {
  if (!claim.selectedForVerification) {
    return {
      ...claim,
      factCheck: skippedResult(claim.verificationSkippedReason)
    };
  }

  const cacheKey = verificationCacheKey(videoId, claim.claim);
  const cached = await getCachedValue(VERIFICATION_CACHE, cacheKey);
  if (cached) {
    logger?.log("verification cache hit", {
      claim: claim.claim,
      verdict: cached.value.factCheck?.verdict,
      resultSource: cached.value.factCheck?.resultSource
    });
    return {
      ...claim,
      ...cached.value,
      cacheHit: true
    };
  }

  if (googleFactCheck.status === "matched") {
    const mapped = classifyFactCheckVerdict(googleFactCheck.verdict);
    const result = {
      googleFactCheck,
      factCheck: {
        ...googleFactCheck,
        status: "matched",
        method: "google_fact_check",
        verdict: mapped.verdict,
        verdictText: googleFactCheck.verdict,
        color: mapped.color,
        explanation: `Existing fact-check match found from ${googleFactCheck.publisher || "a fact-check publisher"}.`,
        sources: googleFactCheck.url
          ? [
              {
                id: "G1",
                title: googleFactCheck.publisher || "Google Fact Check result",
                publisher: googleFactCheck.publisher || "",
                url: googleFactCheck.url,
                snippet: googleFactCheck.matchedClaim || ""
              }
            ]
          : [],
        resultSource: "Google Fact Check API"
      }
    };
    await setCachedValue(VERIFICATION_CACHE, cacheKey, result);
    logger?.log("verdict result", {
      claim: claim.claim,
      verdict: result.factCheck.verdict,
      resultSource: result.factCheck.resultSource
    });
    return { ...claim, ...result };
  }

  const searchResult = await searchTrustedSources(claim.claim, { maxSources: 5, logger });
  const sources = searchResult.sources.map(toDisplaySource);
  if (sources.length < 2) {
    const result = {
      googleFactCheck,
      factCheck: {
        status: "source_verified",
        method: "source_based",
        verdict: "Unverified",
        color: "gray",
        explanation: "Not enough trusted sources were retrieved to verify this claim.",
        sources,
        resultSource: "source-based verification"
      }
    };
    await setCachedValue(VERIFICATION_CACHE, cacheKey, result);
    logger?.log("verdict result", {
      claim: claim.claim,
      verdict: result.factCheck.verdict,
      resultSource: result.factCheck.resultSource
    });
    return { ...claim, ...result };
  }

  let comparison;
  try {
    comparison = await compareClaimToSources(claim, sources);
  } catch (error) {
    comparison = {
      status: "source_verified",
      method: "source_based",
      verdict: "Unverified",
      color: "gray",
      confidence: 0,
      explanation: `Sources were retrieved, but final evidence comparison failed: ${error.message}`,
      evidenceQuality: "insufficient",
      supportingSourceIds: [],
      contradictingSourceIds: [],
      sources,
      resultSource: "source-based verification",
      costs: []
    };
  }
  const result = {
    googleFactCheck,
    factCheck: comparison
  };
  await setCachedValue(VERIFICATION_CACHE, cacheKey, result);
  logger?.log("verdict result", {
    claim: claim.claim,
    verdict: comparison.verdict,
    resultSource: comparison.resultSource,
    sourcesRetrieved: sources.length,
    estimatedCostUsd: comparison.costs?.reduce((sum, item) => sum + item.estimatedCostUsd, 0) || 0
  });
  return { ...claim, ...result };
}
