import { extractClaims } from "./claimExtractor.js";
import { createJsonResponse, hasOpenAIKey } from "./openaiClient.js";

const CLAIM_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["claims"],
  properties: {
    claims: {
      type: "array",
      maxItems: 8,
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "claim",
          "sourceType",
          "timestamp",
          "confidence",
          "priority",
          "priorityScore",
          "harmIfFalse",
          "specificity",
          "reason"
        ],
        properties: {
          claim: { type: "string" },
          sourceType: { type: "string", enum: ["title", "description", "tags", "transcript"] },
          timestamp: { type: "string" },
          confidence: { type: "number", minimum: 0, maximum: 1 },
          priority: { type: "string", enum: ["high", "medium", "low"] },
          priorityScore: { type: "number", minimum: 0, maximum: 1 },
          harmIfFalse: { type: "string", enum: ["high", "medium", "low"] },
          specificity: { type: "string", enum: ["high", "medium", "low"] },
          reason: { type: "string" }
        }
      }
    }
  }
};

const HIGH_IMPORTANCE_TERMS = [
  "election",
  "president",
  "congress",
  "minister",
  "court",
  "law",
  "crime",
  "war",
  "health",
  "vaccine",
  "climate",
  "inflation",
  "economy",
  "jobs",
  "interest",
  "tax",
  "stock",
  "market",
  "bank",
  "fraud",
  "police"
];

function scoreHeuristicClaim(claim) {
  const text = claim.claim.toLowerCase();
  const hasNumber = /\b\d+([,.]\d+)?%?\b/.test(text);
  const hasImportance = HIGH_IMPORTANCE_TERMS.some((term) => text.includes(term));
  const sourceBoost = claim.sourceType === "transcript" ? 0.08 : 0.04;
  const specificity = hasNumber ? "high" : text.length > 80 ? "medium" : "low";
  const harmIfFalse = hasImportance ? (hasNumber ? "high" : "medium") : "low";
  const priorityScore =
    claim.confidence * 0.35 +
    (hasImportance ? 0.3 : 0.08) +
    (hasNumber ? 0.22 : 0.04) +
    sourceBoost;
  const boundedScore = Math.min(0.98, Number(priorityScore.toFixed(2)));

  return {
    ...claim,
    timestamp: claim.timestamp || "",
    priorityScore: boundedScore,
    priority: boundedScore >= 0.72 ? "high" : boundedScore >= 0.52 ? "medium" : "low",
    harmIfFalse,
    specificity,
    reason: claim.reason || "Heuristic ranking based on specificity and public-importance terms."
  };
}

function fallbackExtractAndRank(preparedText) {
  return extractClaims(preparedText, 8)
    .map(scoreHeuristicClaim)
    .sort((a, b) => b.priorityScore - a.priorityScore);
}

function truncate(value, maxLength) {
  const text = String(value || "");
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function buildExtractionInput(preparedText) {
  const chunks = preparedText.sourceChunks.map((chunk) => ({
    sourceType: chunk.sourceType,
    text: truncate(chunk.text, chunk.sourceType === "transcript" ? 18_000 : 4_000)
  }));
  return JSON.stringify({ chunks }, null, 2);
}

export function selectClaimsForVerification(claims, mode = "fast") {
  const limit = mode === "deep" ? 5 : 3;
  const selectedKeys = new Set(
    claims
      .filter((claim) => claim.priority === "high")
      .sort((a, b) => b.priorityScore - a.priorityScore)
      .slice(0, limit)
      .map((claim) => claim.claim)
  );

  return claims.map((claim) => ({
    ...claim,
    selectedForVerification: selectedKeys.has(claim.claim),
    verificationSkippedReason: selectedKeys.has(claim.claim)
      ? ""
      : "Not selected for source-based verification by cost controls."
  }));
}

export async function extractAndRankClaims(preparedText, { mode = "fast", logger } = {}) {
  const fallbackClaims = () => selectClaimsForVerification(fallbackExtractAndRank(preparedText), mode);

  if (!hasOpenAIKey()) {
    const claims = fallbackClaims();
    logger?.log("claims extracted", {
      extractedClaims: claims.length,
      selectedForVerification: claims.filter((claim) => claim.selectedForVerification).length,
      extractionMethod: "heuristic"
    });
    return { claims, extractionMethod: "heuristic", costs: [] };
  }

  const input = buildExtractionInput(preparedText);
  const instructions = [
    "Extract and rank only important, check-worthy factual claims.",
    "Ignore guest introductions, filler, jokes, vague opinions, predictions, self-promotion, and pure questions.",
    "Prioritize claims involving numbers, dates, public policy, public figures, health, science, crime, finance, economy, elections, or public safety.",
    "Do not verify claims here. Only extract and rank by factual checkability, public importance, potential harm if false, specificity, and confidence.",
    "Return strict JSON matching the schema."
  ].join(" ");

  try {
    const result = await createJsonResponse({
      instructions,
      input,
      schema: CLAIM_SCHEMA,
      schemaName: "claim_extraction_and_ranking",
      model: process.env.OPENAI_CLAIM_MODEL || "gpt-5.4-mini",
      fallbackModel: "gpt-4.1-mini",
      maxOutputTokens: 1800
    });
    const claims = selectClaimsForVerification(
      result.data.claims
        .filter((claim) => claim.claim && claim.sourceType)
        .sort((a, b) => b.priorityScore - a.priorityScore),
      mode
    );
    logger?.log("claims extracted", {
      extractedClaims: claims.length,
      selectedForVerification: claims.filter((claim) => claim.selectedForVerification).length,
      extractionMethod: "llm",
      estimatedCostUsd: result.cost.estimatedCostUsd
    });
    return { claims, extractionMethod: "llm", costs: [result.cost] };
  } catch (error) {
    const claims = fallbackClaims();
    logger?.log("claim extraction fallback", {
      reason: error.message,
      extractedClaims: claims.length,
      selectedForVerification: claims.filter((claim) => claim.selectedForVerification).length,
      extractionMethod: "heuristic"
    });
    return { claims, extractionMethod: "heuristic", costs: [] };
  }
}

