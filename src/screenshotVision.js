import { createJsonVisionResponse } from "./openaiClient.js";

const SCREENSHOT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "youtubeTitle",
    "channelName",
    "channelHandle",
    "visibleText",
    "isLikelyYouTube",
    "confidence",
    "reason"
  ],
  properties: {
    youtubeTitle: { type: "string" },
    channelName: { type: "string" },
    channelHandle: { type: "string" },
    visibleText: {
      type: "array",
      items: { type: "string" },
      maxItems: 20
    },
    isLikelyYouTube: { type: "boolean" },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    reason: { type: "string" }
  }
};

export async function extractYouTubeScreenshotText(image, { logger } = {}) {
  logger?.log("screenshot vision extraction attempted", {
    mimeType: image.mimeType,
    byteLength: image.byteLength
  });

  const result = await createJsonVisionResponse({
    instructions: [
      "You extract visible text from screenshots of YouTube video pages or YouTube mobile/video UI.",
      "Return only text visible in the screenshot.",
      "Identify the likely video title, channel name or handle, and other visible text.",
      "Do not infer a title from memory. If the text is cut off, preserve the visible portion.",
      "Return strict JSON matching the schema."
    ].join(" "),
    prompt:
      "Analyze this screenshot. Extract the visible YouTube video title, channel or handle, and all other useful visible text for identifying the video.",
    image,
    schema: SCREENSHOT_SCHEMA,
    schemaName: "youtube_screenshot_text",
    model: process.env.OPENAI_VISION_MODEL || "gpt-4.1-mini",
    fallbackModel: process.env.OPENAI_CLAIM_MODEL || "gpt-4.1-mini",
    maxOutputTokens: 900
  });

  logger?.log("screenshot vision extraction completed", {
    isLikelyYouTube: result.data.isLikelyYouTube,
    confidence: result.data.confidence,
    titleLength: result.data.youtubeTitle.length,
    visibleTextItems: result.data.visibleText.length,
    estimatedCostUsd: result.cost.estimatedCostUsd
  });

  return {
    ...result.data,
    cost: result.cost
  };
}

