const form = document.querySelector("#check-form");
const input = document.querySelector("#youtube-url");
const result = document.querySelector("#result");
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

function renderError(message) {
  result.innerHTML = `<div class="error">${escapeHtml(message)}</div>`;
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

function renderResult(data) {
  const transcriptDisplay =
    data.dataAvailability.transcriptDisplayStatus ||
    (data.dataAvailability.transcriptAvailable ? "Available" : "Transcript not accessible");
  const transcriptSource = data.dataAvailability.transcriptSource
    ? `${data.dataAvailability.transcriptSource}, ${data.dataAvailability.transcriptLength || 0} characters`
    : data.dataAvailability.transcriptStatusMessage;

  result.innerHTML = `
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

    renderResult(payload);
  } catch (error) {
    renderError(error.message || "The video could not be checked.");
  } finally {
    button.disabled = false;
  }
});
