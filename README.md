# News Digest Backend

A Node.js Express backend for fetching news digests using Grok API.

## Setup

1. Install dependencies:
   ```
   npm install
   ```

2. Get a Grok API key from [x.ai](https://x.ai) and add it to `.env`:
   ```
   GROK_API_KEY=your_api_key_here
   ```

3. Start the server:
   ```
   npm start
   ```

## API

### GET /news

Fetches news based on keyword, location, and timeframe.

**Parameters:**
- `keyword` (string): The topic to search for.
- `location` (string): The location for the news.
- `timeframe` (number): Number of days to look back.

**Example:**
```
GET /news?keyword=climate+change&location=United+States&timeframe=7
```

**Response:**
```json
{
  "news": "Grok's response with news summaries..."
}
```
## Response Format
All responses are JSON envelopes. Successful requests look like:
```json
{
  "status": "success",
  "code": 200,
  "query": { "keyword": "climate change", "location": "United States", "timeframe": "7" },
  "duration_ms": 1234,
  "news": [ /* array of article objects */ ]
}
```

On error the body is similar with `"status": "error"` and an `error` string.

### Configuring web-search
The service can optionally make real-time queries using Grok's **web_search tool** via the
Responses API or by using the official SDK. To enable it, set the environment
variable:
```
GROK_USE_WEB_SEARCH=true
```

When enabled the server will send the model a prompt plus a `tools` definition
for `web_search`; the model may invoke the tool to gather current headlines and
then format them into the same JSON structure used by the fallback path. The
code now uses the `@ai-sdk/xai` and `ai` packages as shown below:

```js
import { xai } from '@ai-sdk/xai';
import { generateText } from 'ai';

const { text, sources } = await generateText({
  model: xai('grok-4-1-fast-reasoning'),
  prompt: 'What is xAI?',
  tools: {
    web_search: xai.tools.webSearch(),
  },
});
console.log(text);
console.log('Citations:', sources);
```

Unlike the earlier manual `fetch` implementation, the SDK handles JSON parsing
and tool wiring automatically. Our helper in `app.js` constructs the query and
prompt based on the user's parameters and calls `generateText` just like the
example above.

> **Note:** the Grok web_search tool currently returns model-generated “search”
> results; it does *not* perform actual network queries during this demo. If you
> need genuinely live content you should integrate a dedicated news API or
> search service and feed those results into the model yourself.

If the tool call fails for any reason (network error, validation issue, etc.) the code
will log a warning and automatically fall back to the original chat-completion
prompt.