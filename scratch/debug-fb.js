require('dotenv').config();

const ACCESS_TOKEN = process.env.META_PAGE_ACCESS_TOKEN;
const PAGE_ID = process.env.META_PAGE_ID;
const BASE_URL = "https://graph.facebook.com/v20.0";

async function findPostByPagination() {
  console.log("Fetching feed posts with pagination (no custom fields)...");
  
  let url = `${BASE_URL}/${PAGE_ID}/feed?access_token=${ACCESS_TOKEN}&limit=50`;
  let pageNum = 1;
  let found = false;
  
  while (url && pageNum <= 5) {
    console.log(`\n--- Page ${pageNum} ---`);
    const res = await fetch(url);
    const result = await res.json();
    
    if (result.error) {
      console.error("API Error:", result.error);
      break;
    }
    
    if (!result.data || result.data.length === 0) {
      console.log("No more posts.");
      break;
    }
    
    console.log(`Fetched ${result.data.length} posts.`);
    for (const post of result.data) {
      const msg = post.message || "";
      console.log(`- Post ID: ${post.id} | Msg: "${msg.substring(0, 50)}..."`);
      
      if (msg.toLowerCase().includes("13-light-year") || msg.toLowerCase().includes("13 light") || (msg.toLowerCase().includes("star") && msg.toLowerCase().includes("tail"))) {
        console.log(`\n⭐⭐⭐ EXACT MATCH FOUND! ⭐⭐⭐`);
        console.log(JSON.stringify(post, null, 2));
        
        // Fetch comments for this feed post ID
        const commentRes = await fetch(`${BASE_URL}/${post.id}/comments?access_token=${ACCESS_TOKEN}&fields=id,message,from,created_time`);
        const comments = await commentRes.json();
        console.log(`Comments for matching Feed Post:`, JSON.stringify(comments, null, 2));
        found = true;
        break;
      }
    }
    
    if (found) break;
    url = result.paging?.next || null;
    pageNum++;
  }
}

findPostByPagination();
