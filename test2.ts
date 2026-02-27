import { xai } from '@ai-sdk/xai';
import { generateText } from 'ai';
import dotenv from 'dotenv';
dotenv.config();

var topic = "hong kong";
var region = "hong kong";
var days = 7;

  const systemPrompt = `You are Grok, a highly intelligent news researcher.
Use the web_search tool aggressively to find the most recent, relevant news.
Focus only on credible sources (BBC, Reuters, NYT, local/regional news sites, etc.).
Always include publication dates, key quotes, and direct source links in your summary.
Prioritize news from the last ${days} days only.`;

  const userPrompt = `Find and summarize the top 5-7 most important news stories about "${topic}" in ${region} from the last ${days} days.
Provide:
- A short overall summary
- Bullet points for each major story (title, date, 2-3 sentence summary, source link)
- Any emerging trends or controversies

Use real-time web_search to get the latest information. Cite sources clearly.`;

const { text, sources } = await generateText({
  model: xai.responses('grok-4-1-fast-reasoning'),
  prompt: userPrompt,
  tools: {
    web_search: xai.tools.webSearch(),
  },
});
console.log(text);
console.log('Citations:', sources);