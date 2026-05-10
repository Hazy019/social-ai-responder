require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const { sendDiscordEmbed, COLORS } = require('./notifier');

// 1. Connect to Supabase
const supabase = createClient(
  process.env.SUPABASE_URL, 
  process.env.SUPABASE_SERVICE_KEY
);

const ACCESS_TOKEN = process.env.META_PAGE_ACCESS_TOKEN;
const PAGE_ID = process.env.META_PAGE_ID;
const IG_ID = process.env.META_INSTAGRAM_ID;
const BASE_URL = "https://graph.facebook.com/v20.0";

async function fetchMetaComments() {
  console.log("🚀 Starting Meta (FB/IG) comment fetch...");
  let globalAddedCount = 0;
  let processedPlatforms = [];

  try {
    // --- PART 1: Facebook Page Comments ---
    console.log("📘 Fetching Facebook Page comments...");
    // We fetch the feed and then the comments for each post
    const fbFeedRes = await fetch(`${BASE_URL}/${PAGE_ID}/feed?access_token=${ACCESS_TOKEN}`);
    const fbFeed = await fbFeedRes.json();

    if (fbFeed.data) {
      for (const post of fbFeed.data) {
        const post_id = post.id;
        const commentRes = await fetch(`${BASE_URL}/${post_id}/comments?access_token=${ACCESS_TOKEN}&fields=id,message,from,created_time`);
        const comments = await commentRes.json();

        if (comments.data) {
          for (const comment of comments.data) {
            // Skip if the comment is from the Page itself
            if (comment.from?.id === PAGE_ID) continue;

            const added = await queueComment(comment, post_id, 'facebook');
            if (added) globalAddedCount++;
          }
        }
      }
      processedPlatforms.push(`Facebook (${globalAddedCount} new)`);
    }

    // --- PART 2: Instagram Comments ---
    console.log("📸 Fetching Instagram Media comments...");
    // We fetch the media and then the comments for each
    const igMediaRes = await fetch(`${BASE_URL}/${IG_ID}/media?access_token=${ACCESS_TOKEN}`);
    const igMedia = await igMediaRes.json();

    let igCount = 0;
    if (igMedia.data) {
      for (const media of igMedia.data) {
        const media_id = media.id;
        const commentRes = await fetch(`${BASE_URL}/${media_id}/comments?access_token=${ACCESS_TOKEN}&fields=id,text,username,timestamp`);
        const comments = await commentRes.json();

        if (comments.data) {
          for (const comment of comments.data) {
            // Skip if the comment is from our own IG account (username match)
            // Note: IG API doesn't always return the ID for the commenter easily without extra permissions, 
            // but we can check the username if we have it.
            
            const added = await queueComment(comment, media_id, 'instagram');
            if (added) {
              globalAddedCount++;
              igCount++;
            }
          }
        }
      }
      processedPlatforms.push(`Instagram (${igCount} new)`);
    }

    console.log(`🏁 Finished Meta Fetch. Total new comments: ${globalAddedCount}`);

    if (globalAddedCount > 0) {
      const fields = [
        { name: 'Platforms Checked', value: processedPlatforms.join('\n'), inline: false },
        { name: 'Total New Comments Queued', value: globalAddedCount.toString(), inline: false }
      ];
      await sendDiscordEmbed('📥 Meta Comment Fetch Report', `Successfully fetched and queued comments from Facebook and Instagram.`, COLORS.BLUE, fields);
    }

  } catch (error) {
    console.error("❌ Meta Fetch Error:", error.message);
    await sendDiscordEmbed('⚠️ Meta Fetch Error', `Error processing Meta comments: ${error.message}`, COLORS.RED);
  }
}

async function queueComment(comment, threadId, platform) {
  const text = comment.message || comment.text || "";
  const author = comment.from?.name || comment.username || "Anonymous";
  const commentId = comment.id;

  // 1. Length Filter (Skip if <= 2 words)
  const wordCount = text.trim().split(/\s+/).length;
  if (wordCount <= 2) return false;

  // 2. Spam & Link Filter
  const spamPattern = /http(s)?:\/\/|www\.|t\.me\/|whatsapp|crypto|invest|sub4sub|\.com|\.net/i;
  if (spamPattern.test(text)) return false;

  const { data, error } = await supabase
    .from('comments_queue')
    .upsert([{
      comment_id: commentId,
      thread_id: commentId, // For Meta, we reply directly to the comment ID
      author_name: author,
      original_text: text,
      scheduled_time: new Date().toISOString(),
      status: 'pending',
      retry_count: 0,
      video_id: threadId, // Store the post/media ID here
      video_title: platform === 'facebook' ? 'Facebook Post' : 'Instagram Reel',
      platform: platform,
      target_channel_id: platform === 'facebook' ? PAGE_ID : IG_ID,
      target_channel_name: 'Hazy Insight'
    }], { onConflict: 'comment_id', ignoreDuplicates: true })
    .select();

  if (error) {
    console.error(`⚠️ DB error for Meta comment ${commentId}:`, error.message);
    return false;
  }
  
  return data && data.length > 0;
}

fetchMetaComments();
