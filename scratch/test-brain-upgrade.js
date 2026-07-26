require('dotenv').config();
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { buildReplyPrompt } = require('../api/master-prompt');

async function testBrain() {
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

  const testComments = [
    {
      author: "@vanceclem3983",
      text: "The part you didn’t tell us about.",
      videoTitle: "The Fossil That Broke Science #Shorts",
      videoDesc: "Imagine finding a fossil so weird that scientists literally can't figure out which end is the head for sixty years. That's exactly what happened with the Tully Monster in Illinois."
    },
    {
      author: "@stephenjackson6111",
      text: "It sucks that Google took out the dislike button. Selecting Do not Recommend this Channel.",
      videoTitle: "The Fossil That Broke Science #Shorts",
      videoDesc: "Imagine finding a fossil so weird that scientists literally can't figure out which end is the head for sixty years."
    },
    {
      author: "@withwingsaseagleeyes",
      text: "That's why I'm going to select DO NOT RECOMMEND THIS CHANNEL",
      videoTitle: "The Fossil That Broke Science #Shorts",
      videoDesc: "Imagine finding a fossil so weird that scientists literally can't figure out which end is the head for sixty years."
    }
  ];

  console.log("🚀 Testing improved master prompt with Gemini...\n");

  for (const tc of testComments) {
    console.log(`💬 Viewer: ${tc.author}`);
    console.log(`💬 Comment: "${tc.text}"`);
    
    const prompt = buildReplyPrompt(
      tc.author,
      tc.text,
      tc.videoTitle,
      tc.videoDesc,
      "Hazy Insight",
      "UCize2SQoXPI6RFQYbIGemIg",
      "youtube"
    );

    try {
      const result = await model.generateContent(prompt);
      console.log(`🧠 Reply: "${result.response.text().trim()}"`);
    } catch (err) {
      console.error(`❌ Model failed for ${tc.author}:`, err.message);
    }
    console.log("-".repeat(50));
  }
}

testBrain();
