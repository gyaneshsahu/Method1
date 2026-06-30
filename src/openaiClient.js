import { estimateModelCost } from "./cost.js";

const RESPONSES_URL = "https://api.openai.com/v1/responses";

function getModelCandidates(primary, fallback) {
  return [...new Set([primary, fallback, "gpt-4.1-mini"].filter(Boolean))];
}

function extractResponseText(payload) {
  if (typeof payload.output_text === "string") {
    return payload.output_text;
  }

  const parts = [];
  for (const item of payload.output || []) {
    for (const content of item.content || []) {
      if (typeof content.text === "string") {
        parts.push(content.text);
      }
    }
  }
  return parts.join("\n").trim();
}

export function hasOpenAIKey() {
  return Boolean(process.env.OPENAI_API_KEY);
}

export async function createJsonResponse({
  instructions,
  input,
  schema,
  schemaName,
  model,
  fallbackModel,
  maxOutputTokens = 1200
}) {
  if (!hasOpenAIKey()) {
    throw new Error("OPENAI_API_KEY is not configured.");
  }

  const models = getModelCandidates(model, fallbackModel);
  let lastError = null;

  for (const candidate of models) {
    const response = await fetch(RESPONSES_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: candidate,
        instructions,
        input,
        max_output_tokens: maxOutputTokens,
        text: {
          format: {
            type: "json_schema",
            name: schemaName,
            strict: true,
            schema
          }
        }
      })
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      lastError = new Error(payload.error?.message || `OpenAI API returned ${response.status}.`);
      if ([400, 404].includes(response.status) && models.length > 1) {
        continue;
      }
      throw lastError;
    }

    const outputText = extractResponseText(payload);
    if (!outputText) {
      throw new Error("OpenAI response did not include JSON text.");
    }

    return {
      data: JSON.parse(outputText),
      rawText: outputText,
      usage: payload.usage || null,
      cost: estimateModelCost({
        model: candidate,
        inputText: `${instructions}\n${input}`,
        outputText,
        usage: payload.usage
      })
    };
  }

  throw lastError || new Error("OpenAI API request failed.");
}

export async function createJsonVisionResponse({
  instructions,
  prompt,
  image,
  schema,
  schemaName,
  model,
  fallbackModel,
  maxOutputTokens = 1000
}) {
  if (!hasOpenAIKey()) {
    throw new Error("OPENAI_API_KEY is not configured.");
  }

  const models = getModelCandidates(model, fallbackModel);
  let lastError = null;

  for (const candidate of models) {
    const response = await fetch(RESPONSES_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: candidate,
        instructions,
        input: [
          {
            role: "user",
            content: [
              {
                type: "input_text",
                text: prompt
              },
              {
                type: "input_image",
                image_url: `data:${image.mimeType};base64,${image.base64}`
              }
            ]
          }
        ],
        max_output_tokens: maxOutputTokens,
        text: {
          format: {
            type: "json_schema",
            name: schemaName,
            strict: true,
            schema
          }
        }
      })
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      lastError = new Error(payload.error?.message || `OpenAI API returned ${response.status}.`);
      if ([400, 404].includes(response.status) && models.length > 1) {
        continue;
      }
      throw lastError;
    }

    const outputText = extractResponseText(payload);
    if (!outputText) {
      throw new Error("OpenAI response did not include JSON text.");
    }

    return {
      data: JSON.parse(outputText),
      rawText: outputText,
      usage: payload.usage || null,
      cost: estimateModelCost({
        model: candidate,
        inputText: `${instructions}\n${prompt}\n[image bytes: ${image.byteLength || 0}]`,
        outputText,
        usage: payload.usage
      })
    };
  }

  throw lastError || new Error("OpenAI vision request failed.");
}
