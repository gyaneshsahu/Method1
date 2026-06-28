function mockFactCheckResult() {
  return {
    status: "not_configured",
    verdict: "Google Fact Check API not configured. Source-based fallback may be used.",
    publisher: "Exeon local prototype",
    url: "",
    matchedClaim: "",
    reviewDate: ""
  };
}

function notFoundResult() {
  return {
    status: "not_found",
    verdict: "No existing fact-check match found.",
    publisher: "",
    url: "",
    matchedClaim: "",
    reviewDate: ""
  };
}

export async function lookupFactCheck(claimText) {
  const apiKey = process.env.FACT_CHECK_API_KEY;
  if (!apiKey) {
    return mockFactCheckResult();
  }

  const endpoint = new URL("https://factchecktools.googleapis.com/v1alpha1/claims:search");
  endpoint.searchParams.set("query", claimText);
  endpoint.searchParams.set("key", apiKey);
  endpoint.searchParams.set("languageCode", "en-US");
  endpoint.searchParams.set("pageSize", "1");

  const response = await fetch(endpoint);
  if (!response.ok) {
    return {
      status: "error",
      verdict: `Fact Check API lookup failed with status ${response.status}.`,
      publisher: "",
      url: "",
      matchedClaim: "",
      reviewDate: ""
    };
  }

  const payload = await response.json();
  const match = payload.claims?.[0];
  const review = match?.claimReview?.[0];
  if (!match || !review) {
    return notFoundResult();
  }

  return {
    status: "matched",
    verdict: review.textualRating || "Matched fact-check found.",
    publisher: review.publisher?.name || "",
    url: review.url || "",
    matchedClaim: match.text || "",
    reviewDate: review.reviewDate || ""
  };
}

export async function attachFactChecks(claims) {
  const enriched = [];

  for (const claim of claims) {
    enriched.push({
      ...claim,
      factCheck: await lookupFactCheck(claim.claim)
    });
  }

  return enriched;
}

export async function lookupGoogleFactCheckForClaim(claim, { logger } = {}) {
  const result = await lookupFactCheck(claim.claim);
  logger?.log("google fact check lookup", {
    claim: claim.claim,
    status: result.status,
    googleFactCheckMatch: result.status === "matched"
  });
  return result;
}
