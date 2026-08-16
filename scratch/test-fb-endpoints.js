require('dotenv').config();

const ACCESS_TOKEN = (process.env.META_PAGE_ACCESS_TOKEN || '').replace(/^["']|["']$/g, '');
const PAGE_ID = (process.env.META_PAGE_ID || '').replace(/^["']|["']$/g, '');
const BASE_URL = "https://graph.facebook.com/v20.0";

async function testFacebookAPI() {
  console.log("=== TESTING FACEBOOK API CAPABILITIES ===");

  // 1. Page Info (clean fields)
  console.log("\n1. Testing Page Details (/me)...");
  const meRes = await fetch(`${BASE_URL}/${PAGE_ID}?fields=id,name,username,about,fan_count,followers_count&access_token=${ACCESS_TOKEN}`);
  const meData = await meRes.json();
  console.log("Page Data:", meData);

  // 2. Fetch all types of published posts (posts, feed, published_posts)
  console.log("\n2. Testing /published_posts...");
  const pubRes = await fetch(`${BASE_URL}/${PAGE_ID}/published_posts?fields=id,message,created_time,shares,comments.summary(true){id,message,from,created_time,can_comment,like_count,comment_count,comments{id,message,from}}&limit=10&access_token=${ACCESS_TOKEN}`);
  const pubData = await pubRes.json();
  console.log("Published Posts Response:", JSON.stringify(pubData, null, 2));

  // 3. Test Video Reels
  console.log("\n3. Testing /video_reels with full fields...");
  const reelRes = await fetch(`${BASE_URL}/${PAGE_ID}/video_reels?fields=id,description,created_time,comments.summary(true){id,message,from,created_time,can_comment,comment_count,like_count,comments{id,message,from}}&limit=10&access_token=${ACCESS_TOKEN}`);
  const reelData = await reelRes.json();
  console.log("Reels Response:", JSON.stringify(reelData, null, 2));

  // 4. Test Videos (/videos)
  console.log("\n4. Testing /videos with full fields...");
  const vidRes = await fetch(`${BASE_URL}/${PAGE_ID}/videos?fields=id,title,description,created_time,comments.summary(true){id,message,from,created_time,can_comment,comment_count,like_count,comments{id,message,from}}&limit=10&access_token=${ACCESS_TOKEN}`);
  const vidData = await vidRes.json();
  console.log("Videos Response:", JSON.stringify(vidData, null, 2));
}

testFacebookAPI();
