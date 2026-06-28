export function prepareTextForClaimExtraction(metadata, transcriptResult) {
  const title = metadata.title || "";
  const description = metadata.description || "";
  const tags = Array.isArray(metadata.tags) ? metadata.tags.join(", ") : "";
  const metadataText = [title, description, tags].filter(Boolean).join("\n\n");
  const transcriptText =
    transcriptResult.transcriptStatus === "available" ? transcriptResult.text || "" : "";
  const availableSources = ["title"];

  if (description) {
    availableSources.push("description");
  }

  if (tags) {
    availableSources.push("tags");
  }

  if (transcriptText) {
    availableSources.push("transcript_if_available");
  }

  return {
    metadataText,
    transcriptText,
    availableSources,
    sourceChunks: [
      ...(transcriptText ? [{ sourceType: "transcript", text: transcriptText }] : []),
      { sourceType: "title", text: title },
      { sourceType: "description", text: description },
      { sourceType: "tags", text: tags }
    ].filter((chunk) => chunk.text)
  };
}
