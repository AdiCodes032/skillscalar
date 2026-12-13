import pricing from './pricing.json';

// Note: Rates in pricing.json must be checked against Google's official pricing page.

export function getModelPricing(modelId) {
  const models = pricing?.models || {};
  if (modelId && models[modelId]) {
    return { modelId, rates: models[modelId], date: pricing.date };
  }
  return { modelId: 'default', rates: models.default, date: pricing.date };
}

export function formatUsd(amount) {
  if (!Number.isFinite(amount) || amount <= 0) {
    return '$0.0000';
  }
  if (amount < 0.01) {
    return `$${amount.toFixed(4)}`;
  }
  return `$${amount.toFixed(3)}`;
}

/**
 * Compute derived cost from raw usageMetadata without mutating it.
 * @param {Object} usageMetadata
 * @param {string} [modelId]
 */
export function computeUsageCost(usageMetadata, modelId) {
  if (!usageMetadata || typeof usageMetadata !== 'object') {
    return null;
  }

  const { modelId: resolvedModel, rates, date } = getModelPricing(modelId);
  if (!rates) {
    return null;
  }

  let costUsd = 0;
  let detailedPromptTokens = 0;
  let unclassifiedTokens = 0;

  const promptDetails = Array.isArray(usageMetadata.promptTokensDetails)
    ? usageMetadata.promptTokensDetails
    : [];
  for (const item of promptDetails) {
    const count = Number(item?.tokenCount || 0);
    if (!Number.isFinite(count) || count <= 0) continue;
    detailedPromptTokens += count;
    const mod = String(item?.modality || '').toUpperCase();
    if (mod === 'TEXT') {
      costUsd += (count * rates.input.text) / 1_000_000;
    } else if (mod === 'AUDIO') {
      costUsd += (count * rates.input.audio) / 1_000_000;
    } else if (mod === 'VIDEO') {
      costUsd += (count * rates.input.video) / 1_000_000;
    } else if (mod === 'IMAGE') {
      costUsd += (count * rates.input.image) / 1_000_000;
    } else {
      unclassifiedTokens += count;
      costUsd += (count * rates.input.audio) / 1_000_000;
    }
  }

  const promptTotal = Number(usageMetadata.promptTokenCount || 0);
  if (Number.isFinite(promptTotal) && promptTotal > detailedPromptTokens) {
    const missing = promptTotal - detailedPromptTokens;
    unclassifiedTokens += missing;
    costUsd += (missing * rates.input.audio) / 1_000_000;
  }

  let detailedResponseTokens = 0;
  const responseDetails = Array.isArray(usageMetadata.responseTokensDetails)
    ? usageMetadata.responseTokensDetails
    : [];
  for (const item of responseDetails) {
    const count = Number(item?.tokenCount || 0);
    if (!Number.isFinite(count) || count <= 0) continue;
    detailedResponseTokens += count;
    const mod = String(item?.modality || '').toUpperCase();
    if (mod === 'AUDIO') {
      costUsd += (count * rates.output.audio) / 1_000_000;
    } else {
      costUsd += (count * rates.output.text) / 1_000_000;
    }
  }

  const responseTotal = Number(
    usageMetadata.responseTokenCount ?? usageMetadata.candidatesTokenCount ?? 0
  );
  if (Number.isFinite(responseTotal) && responseTotal > detailedResponseTokens) {
    const extraOut = responseTotal - detailedResponseTokens;
    costUsd += (extraOut * rates.output.text) / 1_000_000;
  }

  const thoughtsTokens = Number(usageMetadata.thoughtsTokenCount || 0);
  if (Number.isFinite(thoughtsTokens) && thoughtsTokens > 0) {
    costUsd += (thoughtsTokens * rates.output.text) / 1_000_000;
  }

  return {
    costUsd,
    unclassifiedTokens,
    hasUnclassified: unclassifiedTokens > 0,
    inputTokens: Math.max(promptTotal, detailedPromptTokens),
    outputTokens: Math.max(responseTotal, detailedResponseTokens),
    thoughtsTokens: Number.isFinite(thoughtsTokens) ? thoughtsTokens : 0,
    model: resolvedModel,
    pricingDate: date,
  };
}
