const form = document.querySelector("#check-form");
const input = document.querySelector("#youtube-url");
const result = document.querySelector("#result");
const screenshotForm = document.querySelector("#screenshot-form");
const screenshotResult = document.querySelector("#screenshot-result");
const loadingTemplate = document.querySelector("#loading-template");

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDate(value) {
  if (!value) {
    return "Unknown";
  }

  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) {
    return value;
  }

  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

function formatDuration(value) {
  if (!value) {
    return "Unknown";
  }

  const match = value.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) {
    return value;
  }

  const [, hours = "0", minutes = "0", seconds = "0"] = match;
  const parts = [];
  if (Number(hours)) {
    parts.push(`${Number(hours)}h`);
  }
  if (Number(minutes)) {
    parts.push(`${Number(minutes)}m`);
  }
  if (Number(seconds) || parts.length === 0) {
    parts.push(`${Number(seconds)}s`);
  }
  return parts.join(" ");
}

function statusLabel(status) {
  if (status === "matched") {
    return "Matched fact-check found";
  }
  if (status === "source_verified") {
    return "Source-based verification";
  }
  if (status === "not_found") {
    return "No match found";
  }
  if (status === "not_configured") {
    return "Google Fact Check not configured";
  }
  if (status === "skipped") {
    return "Not selected";
  }
  return "Lookup error";
}

function statusClass(status) {
  if (status === "matched") {
    return "matched";
  }
  if (status === "mock") {
    return "mock";
  }
  if (status === "source_verified") {
    return "source";
  }
  if (status === "skipped") {
    return "skipped";
  }
  if (status === "not_found") {
    return "not-found";
  }
  return "error-status";
}

function verdictClass(color) {
  if (["red", "yellow", "green", "gray"].includes(color)) {
    return `verdict-${color}`;
  }
  return "verdict-gray";
}

function priorityClass(priority) {
  return `priority-${priority || "low"}`;
}

function renderError(message, target = result) {
  target.innerHTML = `<div class="error">${escapeHtml(message)}</div>`;
}

function renderNotice(message, target) {
  target.innerHTML = `<div class="notice">${escapeHtml(message)}</div>`;
}

function getMethod2Method1Target() {
  let target = screenshotResult.querySelector("#method-2-method-1-result");
  if (!target) {
    target = document.createElement("div");
    target.id = "method-2-method-1-result";
    screenshotResult.appendChild(target);
  }
  return target;
}

function renderInlineList(values, emptyText = "None") {
  const items = (values || []).filter(Boolean);
  if (!items.length) {
    return `<span class="value">${escapeHtml(emptyText)}</span>`;
  }

  return `<ul class="source-list">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function renderClaims(data) {
  if (!data.claims.length) {
    return `<div class="notice">${escapeHtml(data.claimExtractionMessage)}</div>`;
  }

  const cards = data.claims
    .map((claim) => {
      const factCheck = claim.factCheck || {};
      const confidence = Math.round((claim.confidence || 0) * 100);
      const source = claim.sourceType === "transcript" ? "Transcript" : claim.sourceType[0].toUpperCase() + claim.sourceType.slice(1);
      const sources = Array.isArray(factCheck.sources) ? factCheck.sources.slice(0, 5) : [];
      const sourceLinks = sources.length
        ? `<ol class="source-list">${sources
            .map(
              (sourceItem) => `
                <li>
                  <a href="${escapeHtml(sourceItem.url)}" target="_blank" rel="noreferrer">${escapeHtml(sourceItem.title || sourceItem.publisher || sourceItem.url)}</a>
                  ${sourceItem.publisher ? `<span>${escapeHtml(sourceItem.publisher)}</span>` : ""}
                </li>
              `
            )
            .join("")}</ol>`
        : `<p>Not available</p>`;

      return `
        <article class="claim-card ${verdictClass(factCheck.color)}">
          <p class="claim-text">${escapeHtml(claim.claim)}</p>
          <div class="meta-grid">
            <div class="meta-item">
              <span class="label">Source</span>
              <span class="value">${escapeHtml(source)}</span>
            </div>
            <div class="meta-item">
              <span class="label">Confidence</span>
              <span class="value">${confidence}%</span>
            </div>
            <div class="meta-item">
              <span class="label">Priority</span>
              <span class="value"><span class="priority ${priorityClass(claim.priority)}">${escapeHtml(claim.priority || "low")}</span></span>
            </div>
            <div class="meta-item">
              <span class="label">Result source</span>
              <span class="value">${escapeHtml(factCheck.resultSource || factCheck.method || "Not verified")}</span>
            </div>
          </div>
          <div class="fact-check">
            <span class="badge ${statusClass(factCheck.status)}">${statusLabel(factCheck.status)}</span>
            <p><strong>Verdict:</strong> ${escapeHtml(factCheck.verdict || "Unverified")}</p>
            ${
              factCheck.verdictText
                ? `<p><strong>Publisher rating:</strong> ${escapeHtml(factCheck.verdictText)}</p>`
                : ""
            }
            <p><strong>Explanation:</strong> ${escapeHtml(factCheck.explanation || "Not enough evidence to verify.")}</p>
            <div>
              <strong>Sources:</strong>
              ${sourceLinks}
            </div>
          </div>
        </article>
      `;
    })
    .join("");

  return `
    <section class="claims-section">
      <h2>Extracted Claims</h2>
      <div class="claims-list">${cards}</div>
    </section>
  `;
}

function renderMethod1Result(data, target = result) {
  const transcriptDisplay =
    data.dataAvailability.transcriptDisplayStatus ||
    (data.dataAvailability.transcriptAvailable ? "Available" : "Transcript not accessible");
  const transcriptSource = data.dataAvailability.transcriptSource
    ? `${data.dataAvailability.transcriptSource}, ${data.dataAvailability.transcriptLength || 0} characters`
    : data.dataAvailability.transcriptStatusMessage;

  target.innerHTML = `
    <article class="video-card">
      <img src="${escapeHtml(data.video.thumbnailUrl)}" alt="">
      <div class="video-meta">
        <h2>${escapeHtml(data.video.title)}</h2>
        <div class="meta-grid">
          <div class="meta-item">
            <span class="label">Channel</span>
            <span class="value">${escapeHtml(data.video.channelTitle)}</span>
          </div>
          <div class="meta-item">
            <span class="label">Published</span>
            <span class="value">${formatDate(data.video.publishedAt)}</span>
          </div>
          <div class="meta-item">
            <span class="label">Duration</span>
            <span class="value">${formatDuration(data.video.duration)}</span>
          </div>
          <div class="meta-item">
            <span class="label">Video ID</span>
            <span class="value">${escapeHtml(data.videoId)}</span>
          </div>
        </div>
      </div>
    </article>

    <section class="availability">
      <h2>Data Availability</h2>
      <div class="availability-grid">
        <div class="availability-item">
          <span class="label">Metadata</span>
          <span class="value">${data.dataAvailability.metadataAvailable ? "Available" : "Not available"}</span>
        </div>
        <div class="availability-item">
          <span class="label">Transcript</span>
          <span class="value">${escapeHtml(transcriptDisplay)}</span>
        </div>
        <div class="availability-item">
          <span class="label">Checked scope</span>
          <span class="value">${escapeHtml(data.dataAvailability.checkedScope)}</span>
        </div>
        <div class="availability-item">
          <span class="label">Metadata source</span>
          <span class="value">${escapeHtml(data.dataAvailability.metadataStatusMessage)}</span>
        </div>
        <div class="availability-item">
          <span class="label">Transcript source</span>
          <span class="value">${escapeHtml(transcriptSource)}</span>
        </div>
      </div>
      ${
        data.dataAvailability.transcriptAvailable
          ? ""
          : `<p class="availability-message">Transcript visible on YouTube may not be accessible to this prototype.</p>`
      }
    </section>

    <section class="availability">
      <h2>Verification</h2>
      <div class="availability-grid">
        <div class="availability-item">
          <span class="label">Mode</span>
          <span class="value">${escapeHtml(data.verification?.mode || "fast")}</span>
        </div>
        <div class="availability-item">
          <span class="label">Selected claims</span>
          <span class="value">${data.verification?.selectedForVerification || 0} of ${data.verification?.extractedClaims || 0}</span>
        </div>
        <div class="availability-item">
          <span class="label">Google matches</span>
          <span class="value">${data.verification?.googleFactCheckMatches || 0}</span>
        </div>
        <div class="availability-item">
          <span class="label">Estimated API/search cost</span>
          <span class="value">$${Number(data.verification?.estimatedCostUsd || 0).toFixed(6)}</span>
        </div>
      </div>
    </section>

    ${renderClaims(data)}

    <section class="summary">
      <h2>Final Summary</h2>
      <p>${escapeHtml(data.summary.mainMessage)}</p>
    </section>
  `;
}

function renderMatchCards(matches) {
  if (!matches.length) {
    return `<div class="notice">Could not identify the YouTube video from this screenshot.</div>`;
  }

  return `
    <section class="claims-section">
      <h2>Possible Video Matches</h2>
      <div class="match-list">
        ${matches
          .map(
            (match) => `
              <article class="match-card confidence-${escapeHtml(match.confidenceLabel)}">
                <img src="${escapeHtml(match.thumbnailUrl)}" alt="">
                <div class="match-body">
                  <h3>${escapeHtml(match.title)}</h3>
                  <p>${escapeHtml(match.channelTitle)} &bull; ${formatDate(match.publishedAt)}</p>
                  <div class="meta-grid">
                    <div class="meta-item">
                      <span class="label">Confidence</span>
                      <span class="value">${Math.round(match.confidence * 100)}% (${escapeHtml(match.confidenceLabel)})</span>
                    </div>
                    <div class="meta-item">
                      <span class="label">Video ID</span>
                      <span class="value">${escapeHtml(match.videoId)}</span>
                    </div>
                    <div class="meta-item">
                      <span class="label">Matched queries</span>
                      <span class="value">${escapeHtml((match.matchedQueries || []).join(" | ") || "Unknown")}</span>
                    </div>
                    <div class="meta-item">
                      <span class="label">Shorts duration boost</span>
                      <span class="value">${Math.round((match.scoreBreakdown?.shortsDurationScore || 0) * 100)}%</span>
                    </div>
                  </div>
                  <p>${escapeHtml(match.reason)}</p>
                  ${
                    match.confidenceLabel === "high"
                      ? ""
                      : `<button type="button" class="choose-match" data-video-id="${escapeHtml(match.videoId)}">Use this match</button>`
                  }
                </div>
              </article>
            `
          )
          .join("")}
      </div>
    </section>
  `;
}

function renderScreenshotDebug(data) {
  const extraction = data.extraction || {};
  const rawResults = data.rawResults || [];
  const rawResultLines = rawResults.map(
    (item) =>
      `${Math.round(item.confidence * 100)}% ${item.confidenceLabel}: ${item.title} - ${item.channelTitle}`
  );

  return `
    <section class="availability">
      <h2>Method 2 Debug</h2>
      <div class="availability-grid">
        <div class="availability-item">
          <span class="label">Detected screen type</span>
          <span class="value">${escapeHtml(extraction.screenType || "unknown")}</span>
        </div>
        <div class="availability-item">
          <span class="label">Creator handle</span>
          <span class="value">${escapeHtml(extraction.creatorHandle || extraction.channelHandle || "Not detected")}</span>
        </div>
        <div class="availability-item">
          <span class="label">Bottom caption</span>
          <span class="value">${escapeHtml(extraction.bottomCaption || "Not detected")}</span>
        </div>
        <div class="availability-item">
          <span class="label">Topic / overlay text</span>
          <span class="value">${escapeHtml(extraction.topicText || "Not detected")}</span>
        </div>
        <div class="availability-item">
          <span class="label">Audio / series text</span>
          <span class="value">${escapeHtml(extraction.audioOrSeriesText || "Not detected")}</span>
        </div>
        <div class="availability-item">
          <span class="label">Extraction confidence</span>
          <span class="value">${Math.round((extraction.confidence || 0) * 100)}%</span>
        </div>
      </div>
      <div>
        <span class="label">Ignored UI text</span>
        ${renderInlineList(extraction.ignoredUiText)}
      </div>
      <div>
        <span class="label">Search queries attempted</span>
        ${renderInlineList(data.attemptedQueries || data.searchQueries || [])}
      </div>
      <div>
        <span class="label">Top raw results with scores</span>
        ${renderInlineList(rawResultLines)}
      </div>
    </section>
  `;
}

function renderScreenshotResult(data) {
  const extraction = data.extraction || {};
  const visibleText = (extraction.visibleText || []).slice(0, 8);
  const displayTitle =
    extraction.screenType === "youtube_shorts"
      ? extraction.bottomCaption || extraction.topicText || extraction.youtubeTitle
      : extraction.youtubeTitle;
  const displayChannel =
    extraction.screenType === "youtube_shorts"
      ? extraction.creatorName || extraction.creatorHandle || extraction.channelName || extraction.channelHandle
      : extraction.channelName || extraction.channelHandle;
  screenshotResult.innerHTML = `
    <section class="availability">
      <h2>Screenshot Extraction</h2>
      <div class="availability-grid">
        <div class="availability-item">
          <span class="label">Detected screen type</span>
          <span class="value">${escapeHtml(extraction.screenType || "unknown")}</span>
        </div>
        <div class="availability-item">
          <span class="label">Visible title / caption</span>
          <span class="value">${escapeHtml(displayTitle || "Not detected")}</span>
        </div>
        <div class="availability-item">
          <span class="label">Channel / creator</span>
          <span class="value">${escapeHtml(displayChannel || "Not detected")}</span>
        </div>
        <div class="availability-item">
          <span class="label">Vision confidence</span>
          <span class="value">${Math.round((extraction.confidence || 0) * 100)}%</span>
        </div>
        <div class="availability-item">
          <span class="label">Search queries attempted</span>
          <span class="value">${escapeHtml((data.attemptedQueries || [data.searchQuery].filter(Boolean)).join(" | ") || "None")}</span>
        </div>
      </div>
      ${
        visibleText.length
          ? `<p class="small-text">${visibleText.map((item) => escapeHtml(item)).join(" &bull; ")}</p>`
          : ""
      }
    </section>

    ${renderScreenshotDebug(data)}

    ${renderMatchCards(data.matches || [])}

    <section class="summary">
      <h2>Method 2 Result</h2>
      <p>${escapeHtml(data.message)}</p>
    </section>

    <div id="method-2-method-1-result"></div>
  `;

  if (data.method1Result) {
    const nestedResult = screenshotResult.querySelector("#method-2-method-1-result");
    renderMethod1Result(data.method1Result, nestedResult);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const url = input.value.trim();
  const mode = new FormData(form).get("mode") || "fast";
  const button = form.querySelector("button");

  result.replaceChildren(loadingTemplate.content.cloneNode(true));
  button.disabled = true;

  try {
    const response = await fetch("/api/check-youtube", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ url, mode })
    });
    const payload = await response.json();

    if (!response.ok) {
      renderError(payload.error?.message || "The video could not be checked.");
      return;
    }

    renderMethod1Result(payload);
  } catch (error) {
    renderError(error.message || "The video could not be checked.");
  } finally {
    button.disabled = false;
  }
});

screenshotForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = screenshotForm.querySelector("button");
  const fileInput = screenshotForm.querySelector("#screenshot-file");
  const mode = new FormData(form).get("mode") || "fast";

  if (!fileInput.files.length) {
    renderError("Please upload a screenshot image.", screenshotResult);
    return;
  }

  const body = new FormData();
  body.append("screenshot", fileInput.files[0]);
  body.append("mode", mode);
  screenshotResult.replaceChildren(loadingTemplate.content.cloneNode(true));
  button.disabled = true;

  try {
    const response = await fetch("/api/check-screenshot", {
      method: "POST",
      body
    });
    const payload = await response.json();
    if (!response.ok) {
      renderError(payload.error?.message || "The screenshot could not be analyzed.", screenshotResult);
      return;
    }
    renderScreenshotResult(payload);
  } catch (error) {
    renderError(error.message || "The screenshot could not be analyzed.", screenshotResult);
  } finally {
    button.disabled = false;
  }
});

screenshotResult.addEventListener("click", async (event) => {
  const button = event.target.closest(".choose-match");
  if (!button) {
    return;
  }

  const videoId = button.dataset.videoId;
  const mode = new FormData(form).get("mode") || "fast";
  const nestedResult = getMethod2Method1Target();

  console.log("[Method 2] selected videoId", videoId);
  console.log("[Method 2] Method 1 started", { videoId, mode });
  renderNotice("Running Method 1 on selected video...", nestedResult);
  button.disabled = true;

  try {
    const response = await fetch("/api/check-youtube-id", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ videoId, mode })
    });
    const payload = await response.json();
    if (!response.ok) {
      console.error("[Method 2] Method 1 failed", {
        videoId,
        error: payload.error?.message
      });
      renderError(payload.error?.message || "The selected video could not be checked.", nestedResult);
      return;
    }
    console.log("[Method 2] Method 1 completed", { videoId });
    renderMethod1Result(payload, nestedResult);
  } catch (error) {
    console.error("[Method 2] Method 1 failed", {
      videoId,
      error: error.message
    });
    renderError(error.message || "The selected video could not be checked.", nestedResult);
  } finally {
    button.disabled = false;
  }
});
