import "./loadEnv.js";

const DEFAULT_MODEL = process.env.GROK_MODEL || "grok-4-1-fast-reasoning";
const DEFAULT_API_URL = process.env.GROK_API_URL || "https://api.x.ai/v1/responses";
const REQUEST_TIMEOUT_MS = Number(process.env.GROK_TIMEOUT_MS || 45_000);

export class NewsSearchError extends Error {
  constructor(message, statusCode = 500, details = null) {
    super(message);
    this.name = "NewsSearchError";
    this.statusCode = statusCode;
    this.details = details;
  }
}

function getApiKey() {
  const apiKey = process.env.XAI_API_KEY || process.env.GROK_API_KEY;
  if (!apiKey) {
    throw new NewsSearchError(
      "Missing xAI API key. Set XAI_API_KEY (or GROK_API_KEY).",
      500
    );
  }
  return apiKey;
}

function buildPrompt({ keyword, location, timeframe }) {
  return [
    "You are a news data extractor.",
    "Use web search to find recent news stories matching the requested combination.",
    "",
    `keyword: ${keyword}`,
    `location: ${location}`,
    `timeframe: ${timeframe}`,
    "",
    "Return STRICT JSON ONLY with this schema:",
    "{",
    '  "news": [',
    "    {",
    '      "title": "string",',
    '      "summary": "string",',
    '      "source": "string",',
    '      "url": "string",',
    '      "published_at": "ISO date string or null",',
    '      "why_relevant": "string"',
    "    }",
    "  ]",
    "}",
    "",
    "Rules:",
    "1) Return exactly 10 unique news items.",
    "2) No markdown, no code fences, no extra keys.",
    "3) Prefer reputable sources.",
    "4) If an exact publication date is unavailable, set published_at to null."
  ].join("\n");
}

function isValidHttpUrl(value) {
  if (typeof value !== "string" || value.trim().length === 0) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizePublishedAt(value) {
  if (value === null) {
    return null;
  }
  const text = normalizeString(value);
  if (!text) {
    return null;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function extractOutputText(responseJson) {
  if (typeof responseJson?.output_text === "string" && responseJson.output_text.trim()) {
    return responseJson.output_text.trim();
  }

  if (Array.isArray(responseJson?.output)) {
    const parts = [];
    for (const outputItem of responseJson.output) {
      if (typeof outputItem?.text === "string") {
        parts.push(outputItem.text);
      }
      if (Array.isArray(outputItem?.content)) {
        for (const contentItem of outputItem.content) {
          if (typeof contentItem?.text === "string") {
            parts.push(contentItem.text);
          }
          if (typeof contentItem?.output_text === "string") {
            parts.push(contentItem.output_text);
          }
        }
      }
    }

    const joined = parts.join("\n").trim();
    if (joined) {
      return joined;
    }
  }

  if (Array.isArray(responseJson?.choices)) {
    const messageContent = responseJson.choices[0]?.message?.content;
    if (typeof messageContent === "string" && messageContent.trim()) {
      return messageContent.trim();
    }
    if (Array.isArray(messageContent)) {
      const textParts = messageContent
        .map((part) => (typeof part?.text === "string" ? part.text : ""))
        .filter(Boolean);
      if (textParts.length) {
        return textParts.join("\n").trim();
      }
    }
  }

  return "";
}

function extractJsonBlock(text) {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new NewsSearchError("Empty response from Grok.", 502);
  }

  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const maybeJson = fencedMatch ? fencedMatch[1].trim() : trimmed;

  try {
    return JSON.parse(maybeJson);
  } catch {
    const firstBrace = maybeJson.indexOf("{");
    const lastBrace = maybeJson.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const extracted = maybeJson.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(extracted);
      } catch {
        // Continue to final error below.
      }
    }
  }

  throw new NewsSearchError("Grok response was not valid JSON.", 502, maybeJson.slice(0, 800));
}

function normalizeNewsArray(rawNews) {
  if (!Array.isArray(rawNews)) {
    throw new NewsSearchError("Grok JSON did not contain a news array.", 502);
  }

  const unique = [];
  const seen = new Set();

  for (const item of rawNews) {
    const title = normalizeString(item?.title);
    const summary = normalizeString(item?.summary);
    const source = normalizeString(item?.source);
    const url = normalizeString(item?.url);
    const whyRelevant = normalizeString(item?.why_relevant);
    const publishedAt = normalizePublishedAt(item?.published_at);

    if (!title || !summary || !source || !whyRelevant || !isValidHttpUrl(url)) {
      continue;
    }

    const dedupeKey = `${title.toLowerCase()}|${url.toLowerCase()}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);

    unique.push({
      title,
      summary,
      source,
      url,
      published_at: publishedAt,
      why_relevant: whyRelevant
    });
  }

  return unique;
}

function extractCitations(responseJson) {
  const citations = [];
  const seen = new Set();

  if (!Array.isArray(responseJson?.output)) {
    return citations;
  }

  for (const outputItem of responseJson.output) {
    if (!Array.isArray(outputItem?.content)) {
      continue;
    }

    for (const contentItem of outputItem.content) {
      if (!Array.isArray(contentItem?.citations)) {
        continue;
      }

      for (const citation of contentItem.citations) {
        const url = normalizeString(citation?.url);
        const title = normalizeString(citation?.title);
        const source = normalizeString(citation?.source);
        if (!url) {
          continue;
        }
        const key = `${url}|${title}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        citations.push({ url, title: title || null, source: source || null });
      }
    }
  }

  return citations;
}

async function requestGrokJson({ keyword, location, timeframe }) {
  const apiKey = getApiKey();
  const prompt = buildPrompt({ keyword, location, timeframe });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(DEFAULT_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: DEFAULT_MODEL,
        input: [{ role: "user", content: prompt }],
        tools: [{ type: "web_search" }],
        temperature: 0.2
      }),
      signal: controller.signal
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new NewsSearchError("Timed out while waiting for Grok response.", 504);
    }
    throw new NewsSearchError("Failed to call Grok API.", 502, error?.message || String(error));
  } finally {
    clearTimeout(timeoutId);
  }

  const rawText = await response.text();
  let responseJson;

  try {
    responseJson = JSON.parse(rawText);
  } catch {
    throw new NewsSearchError("Grok API returned non-JSON response.", 502, rawText.slice(0, 800));
  }

  if (!response.ok) {
    throw new NewsSearchError(
      `Grok API error (${response.status}).`,
      502,
      JSON.stringify(responseJson).slice(0, 1000)
    );
  }

  return responseJson;
}

export async function fetchNewsFromGrok({ keyword, location, timeframe }) {
  const responseJson = await requestGrokJson({ keyword, location, timeframe });
  const responseText = extractOutputText(responseJson);
  const parsed = extractJsonBlock(responseText);
  const normalized = normalizeNewsArray(parsed.news);

  if (normalized.length < 10) {
    throw new NewsSearchError(
      `Grok returned ${normalized.length} valid items; expected 10.`,
      502,
      responseText.slice(0, 1000)
    );
  }

  return {
    response_id: responseJson?.id || null,
    model: responseJson?.model || DEFAULT_MODEL,
    citations: extractCitations(responseJson),
    news: normalized.slice(0, 10)
  };
}
