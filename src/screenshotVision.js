import { createJsonVisionResponse } from "./openaiClient.js";

const SCREENSHOT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "screenType",
    "youtubeTitle",
    "channelName",
    "channelHandle",
    "creatorHandle",
    "creatorName",
    "bottomCaption",
    "topicText",
    "audioOrSeriesText",
    "ignoredUiText",
    "visibleText",
    "isLikelyYouTube",
    "confidence",
    "reason"
  ],
  properties: {
    screenType: {
      type: "string",
      enum: ["normal_youtube_video", "youtube_shorts", "youtube_search_results", "unknown"]
    },
    youtubeTitle: { type: "string" },
    channelName: { type: "string" },
    channelHandle: { type: "string" },
    creatorHandle: { type: "string" },
    creatorName: { type: "string" },
    bottomCaption: { type: "string" },
    topicText: { type: "string" },
    audioOrSeriesText: { type: "string" },
    ignoredUiText: {
      type: "array",
      items: { type: "string" },
      maxItems: 30
    },
    visibleText: {
      type: "array",
      items: { type: "string" },
      maxItems: 30
    },
    isLikelyYouTube: { type: "boolean" },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    reason: { type: "string" }
  }
};

function normalizeScreenshotExtraction(data) {
  const creatorHandle = data.creatorHandle || data.channelHandle || "";
  const creatorName = data.creatorName || data.channelName || "";

  return {
    ...data,
    creatorHandle,
    creatorName,
    channelHandle: data.channelHandle || creatorHandle,
    channelName: data.channelName || creatorName,
    youtubeTitle: data.youtubeTitle || data.bottomCaption || data.topicText || ""
  };
}

export async function extractYouTubeScreenshotText(image, { logger } = {}) {
  logger?.log("screenshot vision extraction attempted", {
    mimeType: image.mimeType,
    byteLength: image.byteLength
  });

  const result = await createJsonVisionResponse({
    instructions: [
      "You extract visible text from screenshots of YouTube pages.",
      "Classify screenType as normal_youtube_video, youtube_shorts, youtube_search_results, or unknown.",
      "For normal YouTube video pages, fill youtubeTitle, channelName/channelHandle, and visibleText.",
      "For YouTube Shorts, do not combine all visible text into one title.",
      "For Shorts, extract creatorHandle such as @UnfazedIndia, creatorName if visible, bottomCaption, topicText or overlay text, and audioOrSeriesText separately.",
      "For Shorts, bottomCaption is the creator caption near the bottom-left. topicText is large overlay/background/topic text, for example Ethanol Warning boards.",
      "Put UI/navigation labels in ignoredUiText instead of title fields. Ignore labels such as Shorts, Home, Subscriptions, You, FIFA World Cup, Live, Share, Remix, Subscribe, Comments, likes, time, battery, and navigation chips.",
      "Return only visible text. Do not infer from memory. If text is cut off, preserve only the visible portion.",
      "Return strict JSON matching the schema."
    ].join(" "),
    prompt:
      "Analyze this screenshot for YouTube video identification. Extract structured fields, especially separate Shorts creator, caption, overlay/topic, audio/series, ignored UI text, and useful visible text.",
    image,
    schema: SCREENSHOT_SCHEMA,
    schemaName: "youtube_screenshot_text",
    model: process.env.OPENAI_VISION_MODEL || "gpt-4.1-mini",
    fallbackModel: process.env.OPENAI_CLAIM_MODEL || "gpt-4.1-mini",
    maxOutputTokens: 1000
  });

  const data = normalizeScreenshotExtraction(result.data);

  logger?.log("screenshot vision extraction completed", {
    screenType: data.screenType,
    isLikelyYouTube: data.isLikelyYouTube,
    confidence: data.confidence,
    creatorHandle: data.creatorHandle,
    bottomCaptionLength: data.bottomCaption.length,
    topicTextLength: data.topicText.length,
    ignoredUiTextItems: data.ignoredUiText.length,
    visibleTextItems: data.visibleText.length,
    estimatedCostUsd: result.cost.estimatedCostUsd
  });

  return {
    ...data,
    cost: result.cost
  };
}
