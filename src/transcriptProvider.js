import { fetchTranscript } from "youtube-transcript";

const NOT_ACCESSIBLE_MESSAGE = "Transcript visible on YouTube may not be accessible to this prototype.";

function logTranscriptEvent(event, details = {}) {
  console.log(
    JSON.stringify({
      event,
      ...details
    })
  );
}

function normalizeTranscriptSegments(segments) {
  return segments
    .map((segment) => ({
      text: String(segment.text || "").replace(/\s+/g, " ").trim(),
      offset: segment.offset,
      duration: segment.duration,
      lang: segment.lang
    }))
    .filter((segment) => segment.text);
}

export async function getTranscriptStatus(metadata) {
  const videoId = metadata?.videoId;
  logTranscriptEvent("transcript fetch attempted", {
    videoId,
    captionFlag: metadata?.caption || "unknown"
  });

  if (!videoId) {
    const reason = "Cannot fetch transcript because video ID is missing.";
    logTranscriptEvent("transcript failure", { videoId: "", fallbackReason: reason });
    return {
      transcriptStatus: "not_accessible",
      reason,
      message: NOT_ACCESSIBLE_MESSAGE
    };
  }

  try {
    const rawSegments = await fetchTranscript(videoId);
    const segments = normalizeTranscriptSegments(rawSegments);
    const text = segments.map((segment) => segment.text).join(" ");

    if (!text.trim()) {
      const reason = "Transcript provider returned no transcript text.";
      logTranscriptEvent("transcript failure", {
        videoId,
        transcriptLength: 0,
        fallbackReason: reason
      });
      return {
        transcriptStatus: "not_accessible",
        reason,
        message: NOT_ACCESSIBLE_MESSAGE
      };
    }

    logTranscriptEvent("transcript success", {
      videoId,
      transcriptLength: text.length,
      segmentCount: segments.length,
      language: segments[0]?.lang || "unknown"
    });

    return {
      transcriptStatus: "available",
      source: "youtube-transcript",
      text,
      segments,
      transcriptLength: text.length
    };
  } catch (error) {
    const reason = error?.message || "Transcript provider failed.";
    logTranscriptEvent("transcript failure", {
      videoId,
      transcriptLength: 0,
      fallbackReason: reason
    });

    return {
      transcriptStatus: "not_accessible",
      reason,
      message: NOT_ACCESSIBLE_MESSAGE
    };
  }
}

export function transcriptStatusMessage(transcriptResult) {
  if (transcriptResult.transcriptStatus === "available") {
    return "Transcript text was available through youtube-transcript.";
  }

  return NOT_ACCESSIBLE_MESSAGE;
}

export function transcriptDisplayStatus(transcriptResult) {
  if (transcriptResult.transcriptStatus === "available") {
    return "Available";
  }

  return "Transcript not accessible";
}
