require('dotenv').config();

const ACCESS_TOKEN = process.env.META_PAGE_ACCESS_TOKEN;
const IG_ID = process.env.META_INSTAGRAM_ID;
const BASE_URL = "https://graph.facebook.com/v20.0";

async function debugIG() {
  console.log("Fetching Instagram media list...");
  const igMediaRes = await fetch(`${BASE_URL}/${IG_ID}/media?access_token=${ACCESS_TOKEN}&fields=id,caption,media_type,timestamp&limit=50`);
  const igMedia = await igMediaRes.json();
  
  if (igMedia.error) {
    console.error("IG Media Error:", igMedia.error);
    return;
  }
  
  console.log(`Found ${igMedia.data ? igMedia.data.length : 0} media items on Instagram.`);
  
  if (igMedia.data) {
    for (const media of igMedia.data) {
      const caption = media.caption || "";
      console.log(`- Media ID: ${media.id} | Type: ${media.media_type} | Caption: "${caption.substring(0, 50)}..."`);
      
      if (caption.toLowerCase().includes("13-light-year") || caption.toLowerCase().includes("13 light") || caption.toLowerCase().includes("mira")) {
        console.log(`\n⭐⭐⭐ IG MATCH FOUND! ⭐⭐⭐`);
        console.log(JSON.stringify(media, null, 2));
        
        // Fetch comments
        const commentRes = await fetch(`${BASE_URL}/${media.id}/comments?access_token=${ACCESS_TOKEN}&fields=id,text,username,timestamp`);
        const comments = await commentRes.json();
        console.log(`Comments for matching IG Media:`, JSON.stringify(comments, null, 2));
      }
    }
  }
}

debugIG();
