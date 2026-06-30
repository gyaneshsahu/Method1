# Exeon YouTube Link Check

Local proof-of-concept for Exeon Method 1: checking what can be extracted and verified from a pasted YouTube link.

## Run Locally

Install dependencies once:

```powershell
npm.cmd install
```

If npm reports `UNABLE_TO_VERIFY_LEAF_SIGNATURE` on this machine, retry with:

```powershell
$env:NODE_OPTIONS='--use-system-ca'
npm.cmd install
```

Start the app:

```powershell
node server.js
```

Then open:

```text
http://localhost:3000
```

Optional API keys can be placed in `.env`:

```env
YOUTUBE_API_KEY=your_youtube_api_key
FACT_CHECK_API_KEY=your_google_fact_check_api_key
OPENAI_API_KEY=your_openai_api_key
OPENAI_CLAIM_MODEL=gpt-5.4-mini
OPENAI_VERIFY_MODEL=gpt-5.4
OPENAI_VISION_MODEL=gpt-4.1-mini
PORT=3000
```

This prototype works without API keys. Missing keys are reported clearly and mock/fallback behavior is labeled in the UI and API response.

## API

### `GET /`

Serves the local web UI.

### `POST /api/check-youtube`

Request:

```json
{
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
}
```

Response includes:

- extracted `videoId`
- metadata or clearly labeled mock metadata
- transcript availability status from `youtube-transcript`
- LLM-ranked factual claims from available text, with heuristic fallback
- Google Fact Check lookup results
- source-based verification for selected high-priority claims with no Google Fact Check match
- final checked-scope summary

Transcript extraction uses the unofficial `youtube-transcript` package. If a transcript is visible on YouTube but the package cannot access it, the app falls back to metadata only and reports `Transcript not accessible`.

## Method 1C Cost Controls

- Fast check verifies up to 3 high-priority claims.
- Deep check verifies up to 5 high-priority claims.
- Low-value or low-priority claims are shown but not source-verified.
- Verification results are cached by video ID plus normalized claim text.
- Source search results are cached by normalized claim text.
- Cache files are written under `cache/` and ignored by git.

## Method 2 Screenshot Check

Method 2 is available on the same local page under `Method 2: Screenshot Check`.

Flow:

1. Upload a screenshot from a YouTube video page or player.
2. The app uses OpenAI vision to extract visible title, channel/handle, and other visible text.
3. The app searches YouTube Data API using the extracted title and channel text.
4. The top 3 candidate videos are shown with confidence.
5. High-confidence matches automatically run the existing Method 1 pipeline by video ID.
6. Medium/low-confidence matches require the user to choose a candidate.

Endpoint:

```text
POST /api/check-screenshot
multipart/form-data: screenshot=<image>, mode=fast|deep
```

## Tests

```powershell
node --test
```
