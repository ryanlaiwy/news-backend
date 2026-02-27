import "./loadEnv.js";
import http from "node:http";
import { URL } from "node:url";
import { fetchNewsFromGrok, NewsSearchError } from "./grokClient.js";

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const MAX_BODY_BYTES = 1_000_000;

function sendJson(res, statusCode, payload) {
  const responseBody = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(responseBody),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  });
  res.end(responseBody);
}

function sendNoContent(res, statusCode = 204) {
  res.writeHead(statusCode, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  });
  res.end();
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    let size = 0;

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new NewsSearchError("Request body too large.", 413));
        req.destroy();
        return;
      }
      body += chunk;
    });

    req.on("end", () => resolve(body));
    req.on("error", (err) => reject(new NewsSearchError("Failed to read request body.", 400, err.message)));
  });
}

function validateQueryInput(payload) {
  const errors = [];

  const keyword = typeof payload.keyword === "string" ? payload.keyword.trim() : "";
  const location = typeof payload.location === "string" ? payload.location.trim() : "";
  const timeframe = typeof payload.timeframe === "string" ? payload.timeframe.trim() : "";

  if (!keyword) {
    errors.push("keyword is required.");
  }
  if (!location) {
    errors.push("location is required.");
  }
  if (!timeframe) {
    errors.push("timeframe is required.");
  }

  if (keyword.length > 200) {
    errors.push("keyword must be 200 characters or less.");
  }
  if (location.length > 200) {
    errors.push("location must be 200 characters or less.");
  }
  if (timeframe.length > 120) {
    errors.push("timeframe must be 120 characters or less.");
  }

  if (errors.length > 0) {
    throw new NewsSearchError("Invalid request parameters.", 400, errors);
  }

  return { keyword, location, timeframe };
}

async function parseSearchInput(req, urlObject) {
  if (req.method === "GET") {
    return validateQueryInput({
      keyword: urlObject.searchParams.get("keyword"),
      location: urlObject.searchParams.get("location"),
      timeframe: urlObject.searchParams.get("timeframe")
    });
  }

  if (req.method !== "POST") {
    throw new NewsSearchError("Method not allowed.", 405);
  }

  const bodyText = await readRequestBody(req);
  let body;
  try {
    body = bodyText ? JSON.parse(bodyText) : {};
  } catch {
    throw new NewsSearchError("Request body must be valid JSON.", 400);
  }

  return validateQueryInput(body);
}

async function handleNewsSearch(req, res, urlObject) {
  const input = await parseSearchInput(req, urlObject);
  const result = await fetchNewsFromGrok(input);

  return sendJson(res, 200, {
    query: input,
    model: result.model,
    response_id: result.response_id,
    generated_at: new Date().toISOString(),
    count: result.news.length,
    news: result.news,
    citations: result.citations
  });
}

const server = http.createServer(async (req, res) => {
  const urlObject = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  if (req.method === "OPTIONS") {
    return sendNoContent(res, 204);
  }

  if (req.method === "GET" && urlObject.pathname === "/health") {
    return sendJson(res, 200, { status: "ok" });
  }

  if (urlObject.pathname === "/api/news/search" && (req.method === "GET" || req.method === "POST")) {
    try {
      return await handleNewsSearch(req, res, urlObject);
    } catch (error) {
      if (error instanceof NewsSearchError) {
        return sendJson(res, error.statusCode, {
          error: error.message,
          details: error.details
        });
      }

      return sendJson(res, 500, {
        error: "Internal server error.",
        details: error?.message || String(error)
      });
    }
  }

  return sendJson(res, 404, {
    error: "Not found.",
    available_endpoints: ["/health", "/api/news/search"]
  });
});

server.listen(PORT, HOST, () => {
  console.log(`News backend listening at http://${HOST}:${PORT}`);
});
