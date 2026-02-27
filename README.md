# news-backend

Backend API that accepts `keyword`, `location`, and `timeframe`, calls xAI Grok (`grok-4-1-fast-reasoning`) with `web_search`, and returns **10 news items** in JSON format.

## Requirements

- Node.js 18+ (uses built-in `fetch`)
- xAI API key

## Setup

1. Copy environment template:
   ```bash
   cp .env.example .env
   ```
2. Edit `.env` and set:
   - `XAI_API_KEY`
3. Start server:
   ```bash
   npm start
   ```

The API runs by default on `http://localhost:3000`.

## Endpoints

### Health

`GET /health`

### News Search

`POST /api/news/search`

Request body:

```json
{
  "keyword": "AI regulation",
  "location": "United States",
  "timeframe": "last 7 days"
}
```

Response shape:

```json
{
  "query": {
    "keyword": "AI regulation",
    "location": "United States",
    "timeframe": "last 7 days"
  },
  "model": "grok-4-1-fast-reasoning",
  "response_id": "resp_xxx",
  "generated_at": "2026-02-27T00:00:00.000Z",
  "count": 10,
  "news": [
    {
      "title": "string",
      "summary": "string",
      "source": "string",
      "url": "https://example.com",
      "published_at": "2026-02-26T13:00:00.000Z",
      "why_relevant": "string"
    }
  ],
  "citations": [
    {
      "url": "https://example.com",
      "title": "optional title",
      "source": "optional source"
    }
  ]
}
```

You can also call the same endpoint with query params:

`GET /api/news/search?keyword=AI&location=US&timeframe=last%207%20days`