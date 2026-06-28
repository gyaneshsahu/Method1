import { addCosts } from "./cost.js";
import { extractAndRankClaims } from "./claimRanker.js";
import { lookupGoogleFactCheckForClaim } from "./factCheck.js";
import { createVerificationLogger } from "./logging.js";
import { prepareTextForClaimExtraction } from "./textPreparation.js";
import { verifyClaim } from "./sourceVerifier.js";
import {
  getTranscriptStatus,
  transcriptDisplayStatus,
  transcriptStatusMessage
} from "./transcriptProvider.js";
import {
  PublicError,
  buildVideoSummary,
  extractYouTubeVideoId,
  fetchYouTubeMetadata
} from "./youtube.js";

const INVALID_LINK_MESSAGE = "Invalid YouTube link. Please paste a valid YouTube video URL.";
const NO_CLAIMS_MESSAGE = "No clear factual claims found from available text.";

function normalizeMode(mode) {
  return mode === "deep" ? "deep" : "fast";
}

function safeScopeText(checkedScope) {
  return checkedScope === "Metadata + transcript"
    ? "metadata and transcript"
    : "title and description only";
}

function buildSummary({ claims, checkedScope, transcriptAvailable, metadataUsedMock }) {
  const claimCount = claims.length;
  const selectedCount = claims.filter((claim) => claim.selectedForVerification).length;
  const redCount = claims.filter((claim) => claim.factCheck?.color === "red").length;
  const yellowCount = claims.filter((claim) => claim.factCheck?.color === "yellow").length;
  const greenCount = claims.filter((claim) => claim.factCheck?.color === "green").length;
  const checkedCount = claims.filter((claim) =>
    ["google_fact_check", "source_based"].includes(claim.factCheck?.method)
  ).length;

  if (claimCount === 0) {
    return {
      checkedScope,
      mainMessage:
        checkedScope === "Metadata only"
          ? `Checked title and description only. ${NO_CLAIMS_MESSAGE} Transcript not accessible.`
          : `Exeon checked metadata and transcript. ${NO_CLAIMS_MESSAGE}`,
      overallSignal: "Not enough evidence to verify"
    };
  }

  let overallSignal = "Not enough evidence to verify";
  if (redCount > 0) {
    overallSignal = "Major claim appears unsupported";
  } else if (yellowCount > 0) {
    overallSignal = "Some claims need context";
  } else if (checkedCount > 0 && greenCount === checkedCount) {
    overallSignal = "No major unsupported claims detected";
  }

  const transcriptNote = transcriptAvailable ? "" : " Transcript not accessible.";
  const metadataNote = metadataUsedMock
    ? " YouTube metadata is mock because no API key is configured."
    : "";

  return {
    checkedScope,
    overallSignal,
    mainMessage: `${overallSignal}. Exeon checked ${safeScopeText(checkedScope)}. ${claimCount} checkable claim${
      claimCount === 1 ? " was" : "s were"
    } found; ${selectedCount} high-priority claim${
      selectedCount === 1 ? " was" : "s were"
    } selected for verification.${transcriptNote}${metadataNote}`
  };
}

export async function checkYouTubeUrl(inputUrl, options = {}) {
  const mode = normalizeMode(options.mode);
  const logger = createVerificationLogger();
  const videoId = extractYouTubeVideoId(inputUrl);
  if (!videoId) {
    throw new PublicError(INVALID_LINK_MESSAGE, 400);
  }

  logger.log("check started", { videoId, mode });
  const metadataResult = await fetchYouTubeMetadata(videoId);
  const transcriptResult = await getTranscriptStatus(metadataResult.metadata);
  const transcriptAvailable = transcriptResult.transcriptStatus === "available";
  const preparedText = prepareTextForClaimExtraction(metadataResult.metadata, transcriptResult);
  const extraction = await extractAndRankClaims(preparedText, { mode, logger });
  const selectedClaims = extraction.claims.filter((claim) => claim.selectedForVerification);
  logger.log("claims selected for verification", {
    extractedClaims: extraction.claims.length,
    selectedForVerification: selectedClaims.length,
    mode
  });

  const verifiedClaims = [];
  for (const claim of extraction.claims) {
    const googleFactCheck = claim.selectedForVerification
      ? await lookupGoogleFactCheckForClaim(claim, { logger })
      : {
          status: "skipped",
          verdict: "Google Fact Check lookup skipped by cost controls.",
          publisher: "",
          url: "",
          matchedClaim: "",
          reviewDate: ""
        };
    verifiedClaims.push(await verifyClaim({ claim, videoId, googleFactCheck, logger }));
  }

  const claims = verifiedClaims;
  const checkedScope = transcriptAvailable ? "Metadata + transcript" : "Metadata only";
  const verificationCosts = claims.flatMap((claim) => claim.factCheck?.costs || []);
  const allCosts = [...extraction.costs, ...verificationCosts];
  const estimatedCostUsd = addCosts(allCosts);
  logger.log("check completed", {
    videoId,
    mode,
    extractedClaims: claims.length,
    selectedForVerification: claims.filter((claim) => claim.selectedForVerification).length,
    googleFactCheckMatches: claims.filter((claim) => claim.googleFactCheck?.status === "matched").length,
    estimatedCostUsd
  });

  return {
    inputUrl,
    videoId,
    mode,
    video: buildVideoSummary(metadataResult.metadata),
    dataAvailability: {
      metadataAvailable: metadataResult.metadataAvailable,
      metadataStatusMessage: metadataResult.statusMessage,
      transcriptAvailable,
      transcriptStatus: transcriptResult.transcriptStatus,
      transcriptDisplayStatus: transcriptDisplayStatus(transcriptResult),
      transcriptStatusMessage: transcriptStatusMessage(transcriptResult),
      transcriptDetail: transcriptResult.reason || "",
      transcriptSource: transcriptResult.source || "",
      transcriptLength: transcriptResult.transcriptLength || 0,
      checkedScope
    },
    preparedText: {
      availableSources: preparedText.availableSources
    },
    verification: {
      mode,
      maxClaimsVerified: mode === "deep" ? 5 : 3,
      extractedClaims: claims.length,
      selectedForVerification: claims.filter((claim) => claim.selectedForVerification).length,
      sourceBasedVerifications: claims.filter((claim) => claim.factCheck?.method === "source_based").length,
      googleFactCheckMatches: claims.filter((claim) => claim.googleFactCheck?.status === "matched").length,
      estimatedCostUsd,
      costs: allCosts,
      logs: logger.events
    },
    claims,
    claimExtractionMessage: claims.length ? "" : NO_CLAIMS_MESSAGE,
    summary: buildSummary({
      claims,
      checkedScope,
      transcriptAvailable,
      metadataUsedMock: metadataResult.usedMock
    })
  };
}
