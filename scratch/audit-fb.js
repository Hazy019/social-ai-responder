require('dotenv').config();

const ACCESS_TOKEN = (process.env.META_PAGE_ACCESS_TOKEN || '').replace(/^["']|["']$/g, '');
const PAGE_ID = (process.env.META_PAGE_ID || '').replace(/^["']|["']$/g, '');
const BASE_URL = "https://graph.facebook.com/v20.0";

async function inspectFacebook() {
  console.log(`=== FACEBOOK SYSTEM ARCHITECTURE & API AUDIT ===`);
  console.log(`Page ID: ${PAGE_ID}`);
  console.log(`Access Token present: ${Boolean(ACCESS_TOKEN)} (Length: ${ACCESS_TOKEN.length})`);

  // 1. Check Page Details
  console.log(`\n--- 1. Page Info ---`);
  try {
    const pageRes = await fetch(`${BASE_URL}/${PAGE_ID}?fields=id,name,username,category,link,tasks,access_token&access_token=${ACCESS_TOKEN}`);
    const pageData = await pageRes.json();
    console.log("Page Info Response:", JSON.stringify(pageData, null, 2));
  } catch (err) {
    console.error("Page Info Error:", err);
  }

  // 2. Check /feed
  console.log(`\n--- 2. Page Feed (Posts, Shares, Links) ---`);
  try {
    const feedRes = await fetch(`${BASE_URL}/${PAGE_ID}/feed?fields=id,message,story,created_time,status_type,shares,comments.summary(true)&limit=10&access_token=${ACCESS_TOKEN}`);
    const feedData = await feedRes.json();
    console.log("Feed Data summary:", feedData.data ? `Found ${feedData.data.length} posts` : JSON.stringify(feedData));
    if (feedData.data) {
      feedData.data.forEach((p, idx) => {
        console.log(` [${idx}] Post ID: ${p.id} | Story/Msg: "${(p.message || p.story || '').substring(0, 40)}" | Comments Count: ${p.comments?.summary?.total_count || 0}`);
      });
    }
  } catch (err) {
    console.error("Feed Error:", err);
  }

  // 3. Check /video_reels
  console.log(`\n--- 3. Page Video Reels ---`);
  try {
    const reelsRes = await fetch(`${BASE_URL}/${PAGE_ID}/video_reels?fields=id,description,created_time,comments.summary(true)&limit=10&access_token=${ACCESS_TOKEN}`);
    const reelsData = await reelsRes.json();
    console.log("Video Reels summary:", reelsData.data ? `Found ${reelsData.data.length} reels` : JSON.stringify(reelsData));
    if (reelsData.data) {
      reelsData.data.forEach((r, idx) => {
        console.log(` [${idx}] Reel ID: ${r.id} | Desc: "${(r.description || '').substring(0, 40)}" | Comments Count: ${r.comments?.summary?.total_count || 0}`);
      });
    }
  } catch (err) {
    console.error("Reels Error:", err);
  }

  // 4. Check /videos
  console.log(`\n--- 4. Page Published Videos ---`);
  try {
    const vidRes = await fetch(`${BASE_URL}/${PAGE_ID}/videos?fields=id,title,description,created_time,comments.summary(true)&limit=10&access_token=${ACCESS_TOKEN}`);
    const vidData = await vidRes.json();
    console.log("Videos summary:", vidData.data ? `Found ${vidData.data.length} videos` : JSON.stringify(vidData));
    if (vidData.data) {
      vidData.data.forEach((v, idx) => {
        console.log(` [${idx}] Video ID: ${v.id} | Title: "${(v.title || v.description || '').substring(0, 40)}" | Comments Count: ${v.comments?.summary?.total_count || 0}`);
      });
    }
  } catch (err) {
    console.error("Videos Error:", err);
  }

  // 5. Deep Comment Structure Inspection on any post found
  console.log(`\n--- 5. Comments & Reply Structure Inspection ---`);
  try {
    const feedRes = await fetch(`${BASE_URL}/${PAGE_ID}/feed?fields=id,message,comments{id,message,from,created_time,comment_count,like_count,can_comment,parent,comments{id,message,from,created_time}}&limit=10&access_token=${ACCESS_TOKEN}`);
    const feedData = await feedRes.json();
    if (feedData.data) {
      for (const post of feedData.data) {
        if (post.comments && post.comments.data && post.comments.data.length > 0) {
          console.log(`\nPost ${post.id} has ${post.comments.data.length} comments:`);
          console.log(JSON.stringify(post.comments.data, null, 2));
        }
      }
    }
  } catch (err) {
    console.error("Comments error:", err);
  }
}

inspectFacebook();
