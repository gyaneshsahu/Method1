const DEFAULT_INPUT_PRICE_PER_MILLION = 0.15;
const DEFAULT_OUTPUT_PRICE_PER_MILLION = 0.6;

const MODEL_PRICES = {
  "gpt-5.4": { input: 1.25, output: 10 },
  "gpt-5.4-mini": { input: 0.25, output: 2 },
  "gpt-5.1": { input: 1.25, output: 10 },
  "gpt-5.1-mini": { input: 0.25, output: 2 },
  "gpt-4.1": { input: 2, output: 8 },
  "gpt-4.1-mini": { input: 0.4, output: 1.6 }
};

function estimateTokensFromText(text) {
  return Math.max(1, Math.ceil(String(text || "").length / 4));
}

export function estimateModelCost({ model, inputText, outputText, usage }) {
  const price = MODEL_PRICES[model] || {
    input: DEFAULT_INPUT_PRICE_PER_MILLION,
    output: DEFAULT_OUTPUT_PRICE_PER_MILLION
  };

  const inputTokens = usage?.input_tokens || estimateTokensFromText(inputText);
  const outputTokens = usage?.output_tokens || estimateTokensFromText(outputText);
  const cost =
    (inputTokens / 1_000_000) * price.input + (outputTokens / 1_000_000) * price.output;

  return {
    model,
    inputTokens,
    outputTokens,
    estimatedCostUsd: Number(cost.toFixed(6))
  };
}

export function addCosts(costs) {
  return Number(costs.reduce((sum, item) => sum + (item?.estimatedCostUsd || 0), 0).toFixed(6));
}

