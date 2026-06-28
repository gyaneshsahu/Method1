const PRIORITY_TERMS = [
  "all-time",
  "record",
  "highest",
  "lowest",
  "increase",
  "decrease",
  "rose",
  "fell",
  "dropped",
  "added",
  "lost",
  "ban",
  "law",
  "court",
  "election",
  "president",
  "minister",
  "congress",
  "senate",
  "government",
  "crime",
  "police",
  "health",
  "vaccine",
  "climate",
  "science",
  "study",
  "research",
  "economy",
  "inflation",
  "jobs",
  "fuel",
  "prices",
  "war",
  "public"
];

const OPINION_TERMS = [
  "i think",
  "i feel",
  "best",
  "worst",
  "amazing",
  "terrible",
  "should",
  "could",
  "might",
  "maybe",
  "opinion",
  "reaction",
  "review"
];

const GREETING_TERMS = ["hello", "welcome", "thanks for watching", "subscribe", "like and share"];

function splitSentences(text) {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+|[|\n\r]+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function hasNumberOrDate(sentence) {
  return /\b\d+([,.]\d+)?%?\b/.test(sentence) ||
    /\b(19|20)\d{2}\b/.test(sentence) ||
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(sentence);
}

function scoreSentence(sentence) {
  const lower = sentence.toLowerCase();
  if (sentence.endsWith("?")) {
    return null;
  }

  if (sentence.length < 25 || sentence.length > 260) {
    return null;
  }

  if (GREETING_TERMS.some((term) => lower.includes(term))) {
    return null;
  }

  const hasPriorityTerm = PRIORITY_TERMS.some((term) => lower.includes(term));
  const hasOpinionTerm = OPINION_TERMS.some((term) => lower.includes(term));
  const hasConcreteSignal = hasNumberOrDate(sentence) || hasPriorityTerm;

  if (!hasConcreteSignal || (hasOpinionTerm && !hasNumberOrDate(sentence))) {
    return null;
  }

  let confidence = 0.52;
  const reasons = [];

  if (hasNumberOrDate(sentence)) {
    confidence += 0.22;
    reasons.push("contains a number or date");
  }

  if (hasPriorityTerm) {
    confidence += 0.18;
    reasons.push("mentions a topic commonly suited to verification");
  }

  if (/\b(is|are|was|were|has|have|will|did|reached|added|lost|rose|fell)\b/i.test(sentence)) {
    confidence += 0.08;
    reasons.push("is phrased as a factual assertion");
  }

  return {
    confidence: Math.min(0.95, Number(confidence.toFixed(2))),
    reason: `This sentence ${reasons.join(" and ")}.`
  };
}

export function extractClaims(preparedText, limit = 5) {
  const claims = [];
  const seen = new Set();
  const sourceChunks = preparedText.sourceChunks;

  for (const chunk of sourceChunks) {
    const candidates =
      chunk.sourceType === "tags"
        ? chunk.text.split(",").map((tag) => tag.trim()).filter(Boolean)
        : splitSentences(chunk.text);

    for (const candidate of candidates) {
      const sentence = candidate.replace(/^[-*#\s]+/, "").trim();
      const normalized = sentence.toLowerCase();
      if (seen.has(normalized)) {
        continue;
      }

      const score = scoreSentence(sentence);
      if (!score) {
        continue;
      }

      seen.add(normalized);
      claims.push({
        claim: sentence,
        sourceType: chunk.sourceType,
        confidence: score.confidence,
        reason: score.reason
      });

      if (claims.length >= limit) {
        return claims;
      }
    }
  }

  return claims;
}
