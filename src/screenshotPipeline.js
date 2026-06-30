import { createVerificationLogger } from "./logging.js";
import { checkYouTubeByVideoId } from "./pipeline.js";
import { extractYouTubeScreenshotText } from "./screenshotVision.js";
import { findYouTubeMatchesFromScreenshot } from "./youtubeSearch.js";

const HIGH_CONFIDENCE_THRESHOLD = 0.75;

export async function checkScreenshot(image, options = {}) {
  const mode = options.mode === "deep" ? "deep" : "fast";
  const logger = createVerificationLogger();
  logger.log("method 2 screenshot check started", {
    mode,
    mimeType: image.mimeType,
    byteLength: image.byteLength
  });

  const extraction = await extractYouTubeScreenshotText(image, { logger });
  const search = await findYouTubeMatchesFromScreenshot(extraction, { logger });
  const topMatch = search.matches[0] || null;
  const shouldAutoCheck = Boolean(topMatch && topMatch.confidence >= HIGH_CONFIDENCE_THRESHOLD);
  let method1Result = null;

  if (shouldAutoCheck) {
    logger.log("method 2 auto handoff to method 1", {
      videoId: topMatch.videoId,
      confidence: topMatch.confidence
    });
    method1Result = await checkYouTubeByVideoId(topMatch.videoId, { mode });
  }

  if (!search.matches.length) {
    logger.log("method 2 no match found", {
      title: extraction.youtubeTitle,
      channelName: extraction.channelName,
      channelHandle: extraction.channelHandle
    });
  } else if (!shouldAutoCheck) {
    logger.log("method 2 user choice required", {
      topConfidence: topMatch.confidence,
      topConfidenceLabel: topMatch.confidenceLabel
    });
  }

  return {
    mode,
    extraction,
    searchQuery: search.query,
    searchQueries: search.searchQueries || [search.query].filter(Boolean),
    attemptedQueries: search.attemptedQueries || [search.query].filter(Boolean),
    rawResults: search.rawResults || [],
    matches: search.matches,
    autoChecked: shouldAutoCheck,
    selectedVideoId: shouldAutoCheck ? topMatch.videoId : "",
    method1Result,
    message: search.matches.length
      ? shouldAutoCheck
        ? "High-confidence YouTube match found. Method 1 was run automatically."
        : extraction.screenType === "youtube_shorts" && topMatch.confidenceLabel === "low"
          ? "Low-confidence Shorts matches found. Choose one only if it looks right."
          : "Possible matches found. Choose one to run Method 1."
      : extraction.screenType === "youtube_shorts"
        ? "Could not confidently identify this Short."
        : "Could not identify the YouTube video from this screenshot.",
    logs: logger.events
  };
}

