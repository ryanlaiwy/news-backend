const express = require('express');
// use the official SDK for Grok / xAI
const { xai } = require('@ai-sdk/xai');
// use the official SDK for text generation
const { generateText } = require('ai');
if (!generateText) {
  throw new Error('unable to load generateText from the `ai` package');
}

const app = express();
const port = process.env.PORT || 3000;

require('dotenv').config();

// ensure we have credentials for xAI before starting
if (!process.env.XAI_API_KEY) {
  console.error('ERROR: environment variable XAI_API_KEY is not set');
  console.error('Please add your xAI key to .env or export it before running.');
  process.exit(1);
}

app.use(express.json());

// Endpoint to fetch news
app.get('/news', async (req, res) => {
  const { keyword, location, timeframe } = req.query;

  if (!keyword || !location || !timeframe) {
    return res.status(400).json({
      status: 'error',
      code: 400,
      error: 'Missing required parameters: keyword, location, timeframe',
    });
  }

  const startTime = Date.now();
  try {
    const newsResult = await fetchNews(keyword, location, timeframe);
    const duration = Date.now() - startTime;

    return res.status(200).json({
      status: 'success',
      code: 200,
      query: { keyword, location, timeframe },
      duration_ms: duration,
      news: newsResult.news,
    });
  } catch (error) {
    const duration = Date.now() - startTime;
    return res.status(500).json({
      status: 'error',
      code: 500,
      query: { keyword, location, timeframe },
      duration_ms: duration,
      error: error.message || 'Failed to fetch news',
    });
  }
});

// Fetch news using Grok's web search capability
async function fetchNews(keyword, location, timeframe) {
  // Determine max items based on timeframe
  const maxItems = timeframe === '1' ? 10 : 20;
  
  const prompt = `You are a current events expert. Today's date is ${new Date().toISOString().split('T')[0]}.

Search for recent news articles about "${keyword}" in "${location}" from the last ${timeframe} days.

CRITICAL REQUIREMENT: Return EXACTLY ${maxItems} or MORE news items with ALL required fields. No exceptions.

Return ONLY a valid JSON object (no markdown, no extra text) with this exact structure:
{
  "recap": {
    "keyword": "${keyword}",
    "location": "${location}",
    "timeframe": ${timeframe}
  },
  "news": [
    {
      "title": "article title",
      "summary": "brief summary",
      "publication_date": "YYYY-MM-DD",
      "source": "news source name",
      "source_url": "https://example.com/article",
      "importance_score": 0.95,
      "sentiment_description": "78% of people feel positive about this, 15% concerned, 7% neutral",
      "rank": 1
    }
  ]
}

Importance Score Definition:
- importance_score (0-1) is based on TRACTION within the timeframe: the number of mentions, shares, engagements, and discussions about this news on Twitter and web search results
- Higher score = more traction and engagement from netizens
- Score 0.9-1.0: Viral news with massive engagement (thousands+ of mentions/shares)
- Score 0.7-0.89: High traction news (hundreds of mentions/shares)
- Score 0.5-0.69: Moderate traction (dozens of mentions/shares)
- Score 0.3-0.49: Low traction (few mentions/shares)
- Score below 0.3: Minimal engagement

Sentiment Description - MANDATORY FOR EVERY ARTICLE:
- Analyze netizen feedback from Twitter and web comments (NOT the news article text itself)
- Provide a percentage-based sentiment breakdown with percentages that sum to 100%
- Examples: "62% angry, 20% supportive, 18% neutral" or "78% feel positive about this, 15% concerned, 7% indifferent"
- Use real sentiment percentages based on social media reaction data
- Focus on actual public sentiment from social media, not your own analysis of the article text

Source URL - MANDATORY FOR EVERY ARTICLE:
- Must be a valid, direct HTTP/HTTPS URL to the actual news article
- Must be real, accessible URLs (not placeholder URLs)
- Examples: https://www.cnn.com/politics/article, https://www.bbc.com/news/article

MANDATORY RULES - DO NOT IGNORE:
- Return MINIMUM ${maxItems} news items (${maxItems} or more)
- EVERY item MUST have all these fields: title, summary, publication_date (YYYY-MM-DD format), source, source_url (valid HTTP/HTTPS URL), importance_score (0-1), sentiment_description (percentage breakdown), rank
- EVERY sentiment_description must be a percentage breakdown (e.g., "X% feeling A, Y% feeling B, Z% feeling C")
- EVERY source_url must be a real, valid HTTP/HTTPS URL
- Sort by importance_score descending
- publication_date must be within the last ${timeframe} days - CRITICAL: do not include articles older than this
- Respond with ONLY the JSON object, nothing else
- If you cannot find ${maxItems} articles with complete information, provide as many complete articles as possible`;

  const { text, sources } = await generateText({
    model: xai.responses('grok-4-1-fast-reasoning'),
    prompt,
    tools: {
      web_search: xai.tools.webSearch(),
    },
  });

  try {
    const result = JSON.parse(text);
    
    // Validate and filter news items - ensure all required fields are present
    if (result.news && Array.isArray(result.news)) {
      result.news = result.news.filter(item => {
        // Validate required fields
        if (!item.source_url) {
          console.warn(`Missing source_url for article: "${item.title}"`);
          return false;
        }
        if (!item.sentiment_description) {
          console.warn(`Missing sentiment_description for article: "${item.title}"`);
          return false;
        }
        
        // Validate URL format
        try {
          new URL(item.source_url);
        } catch {
          console.warn(`Invalid URL for article "${item.title}": ${item.source_url}`);
          return false;
        }
        
        return true;
      });
      
      // Log if we got fewer items than requested
      if (result.news.length < maxItems) {
        console.warn(`Warning: Only received ${result.news.length} articles, requested minimum was ${maxItems}`);
      }
    }
    
    // Include sources if available
    if (sources && sources.length > 0) {
      result.sources = sources;
    }
    
    return result;
  } catch (err) {
    console.error('Unable to parse model output as JSON:', text);
    throw new Error('Model returned invalid JSON');
  }
}

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});