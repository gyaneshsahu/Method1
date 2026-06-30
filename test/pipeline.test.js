import test from "node:test";
import assert from "node:assert/strict";

import { extractClaims } from "../src/claimExtractor.js";
import { selectClaimsForVerification } from "../src/claimRanker.js";
import { checkYouTubeByVideoId } from "../src/pipeline.js";
import { prepareTextForClaimExtraction } from "../src/textPreparation.js";
import { extractYouTubeVideoId } from "../src/youtube.js";

test("extracts video IDs from supported YouTube URL formats", () => {
  const expected = "dQw4w9WgXcQ";

  assert.equal(extractYouTubeVideoId(`https://www.youtube.com/watch?v=${expected}`), expected);
  assert.equal(extractYouTubeVideoId(`https://youtu.be/${expected}`), expected);
  assert.equal(extractYouTubeVideoId(`https://youtube.com/shorts/${expected}`), expected);
  assert.equal(extractYouTubeVideoId(`https://m.youtube.com/watch?v=${expected}&t=60s`), expected);
});

test("rejects invalid YouTube links", () => {
  assert.equal(extractYouTubeVideoId("hello world"), null);
  assert.equal(extractYouTubeVideoId("https://example.com/watch?v=dQw4w9WgXcQ"), null);
  assert.equal(extractYouTubeVideoId("https://youtube.com/watch"), null);
});

test("rejects invalid video IDs before Method 1 handoff", async () => {
  await assert.rejects(() => checkYouTubeByVideoId("not a valid id"), /Invalid YouTube video ID/);
});

test("extracts checkable claims and ignores weak text", () => {
  const preparedText = prepareTextForClaimExtraction(
    {
      title: "Fuel prices reached record highs in 2024",
      description: "Welcome back. This is my opinion. The economy added 250,000 jobs in March.",
      tags: ["economy", "jobs"]
    },
    { transcriptStatus: "not_available" }
  );

  const claims = extractClaims(preparedText);

  assert.equal(claims.length, 2);
  assert.equal(claims[0].sourceType, "title");
  assert.match(claims[0].claim, /Fuel prices/);
  assert.match(claims[1].claim, /250,000 jobs/);
});

test("returns no claims for weak non-factual metadata", () => {
  const preparedText = prepareTextForClaimExtraction(
    {
      title: "A day at the zoo",
      description: "Welcome back. This is a short personal video.",
      tags: ["zoo", "personal video"]
    },
    { transcriptStatus: "not_available" }
  );

  assert.deepEqual(extractClaims(preparedText), []);
});

test("extracts from transcript and metadata when transcript is available", () => {
  const preparedText = prepareTextForClaimExtraction(
    {
      title: "Fuel prices reached record highs in 2024",
      description: "The economy added 250,000 jobs in March.",
      tags: ["economy", "jobs"]
    },
    {
      transcriptStatus: "available",
      text: "A public health study found vaccine effectiveness reached 82 percent in 2023."
    }
  );

  const claims = extractClaims(preparedText);

  assert.equal(claims.length, 3);
  assert.equal(claims[0].sourceType, "transcript");
  assert.equal(claims[1].sourceType, "title");
  assert.equal(claims[2].sourceType, "description");
});

test("selects only high-priority claims within fast and deep limits", () => {
  const claims = Array.from({ length: 6 }, (_, index) => ({
    claim: `High priority claim ${index + 1}`,
    priority: "high",
    priorityScore: 1 - index * 0.05
  })).concat([
    {
      claim: "Medium priority claim",
      priority: "medium",
      priorityScore: 0.9
    }
  ]);

  assert.equal(selectClaimsForVerification(claims, "fast").filter((claim) => claim.selectedForVerification).length, 3);
  assert.equal(selectClaimsForVerification(claims, "deep").filter((claim) => claim.selectedForVerification).length, 5);
  assert.equal(
    selectClaimsForVerification(claims, "deep").find((claim) => claim.claim === "Medium priority claim").selectedForVerification,
    false
  );
});
