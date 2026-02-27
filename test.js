// grok-news-fetcher.js
// Node.js script to fetch latest news using Grok-4-1-fast-reasoning with built-in web_search tool
// Run with: node grok-news-fetcher.js "your topic" "your region" 7
// Example: node grok-news-fetcher.js "AI regulations" "European Union" 5

import OpenAI from "openai";
import dotenv from "dotenv";

// Load API key from .env file (create .env with XAI_API_KEY=your_key_here)
dotenv.config();

if (!process.env.XAI_API_KEY) {
  console.error("❌ Please set your XAI_API_KEY in a .env file or as an environment variable.");
  console.error("   Get your key at: https://console.x.ai");
  process.exit(1);
}

const client = new OpenAI({
  apiKey: process.env.XAI_API_KEY,
  baseURL: "https://api.x.ai/v1",
  timeout: 360000, // 6 minutes – good for reasoning + tool calls
});

async function fetchNews() {
  // Parse command-line arguments
  const args = process.argv.slice(2);
  if (args.length < 3) {
    console.error("❌ Usage: node grok-news-fetcher.js \"<topic>\" \"<region>\" <days>");
    console.error('   Example: node grok-news-fetcher.js "climate policy" "Germany" 10');
    process.exit(1);
  }

  const topic = args[0];
  const region = args[1];
  const days = parseInt(args[2]);

  if (isNaN(days) || days < 1) {
    console.error("❌ Days must be a positive number.");
    process.exit(1);
  }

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

  console.log(`🔍 Searching news about "${topic}" in ${region} (last ${days} days)...\n`);
  console.log("⏳ Grok is reasoning and using web search...\n");

  try {
    const stream = await client.responses.create({
      model: "grok-4-1-fast-reasoning",   // Exactly the model you requested
      input: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      tools: [
        { type: "web_search" },     // Built-in real-time web search (server-side)
        // { type: "x_search" }     // Optional: uncomment for X/Twitter buzz
      ],
      stream: true,
      // temperature: 0.7,        // You can tweak if you want more creative summaries
    });

    for await (const event of stream) {
      if (event.delta?.content) {
        console.log(event.delta.content);
        process.stdout.write(event.delta.content);
      }
    }

    console.log("\n\n✅ Done! Grok automatically included sources and citations from web_search.");
  } catch (error) {
    console.error("❌ API Error:", error.message);
    if (error.status === 401) console.error("   Check your XAI_API_KEY.");
    if (error.status === 429) console.error("   Rate limit hit – try again later.");
  }
}

fetchNews();