require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const { sendDiscordEmbed, COLORS } = require('./notifier');

// 1. Connect to Supabase
const supabase = createClient(
  process.env.SUPABASE_URL, 
  process.env.SUPABASE_SERVICE_KEY
);

const ACCESS_TOKEN = (process.env.META_PAGE_ACCESS_TOKEN || '').replace(/^["']|["']$/g, '');
const PAGE_ID = (process.env.META_PAGE_ID || '').replace(/^["']|["']$/g, '');
const IG_ID = (process.env.META_INSTAGRAM_ID || '').replace(/^["']|["']$/g, '');
const BASE_URL = "https://graph.facebook.com/v20.0";

async function fetchMetaComments() {
  console.log("🚀 Starting Meta (FB/IG) comment fetch...");
  let globalAddedCount = 0;
  let processedPlatforms = [];

  try {
    // --- PART 1: Facebook Reels Comments (via /video_reels) ---
    // NOTE: The /feed endpoint does NOT reliably return Reels.
    // We must use /video_reels to get them, then query comments on each reel.
    // REQUIRED TOKEN PERMISSIONS: pages_read_engagement, pages_read_user_content
    console.log("📘 Fetching Facebook Reels comments via /video_reels...");
    let fbCount = 0;

    const fbReelsRes = await fetch(`${BASE_URL}/${PAGE_ID}/video_reels?access_token=${ACCESS_TOKEN}&limit=25`);
    const fbReels = await fbReelsRes.json();

    if (fbReels.error) {
      console.error(`⚠️ Facebook Reels fetch error: ${fbReels.error.message}`);
      if (fbReels.error.code === 200) {
        console.error("   ❗ This is a PERMISSIONS error. Ensure your META_PAGE_ACCESS_TOKEN has:");
        console.error("      pages_read_engagement, pages_read_user_content, pages_manage_comments");
      }
    } else if (fbReels.data) {
      console.log(`   Found ${fbReels.data.length} reels.`);
      for (const reel of fbReels.data) {
        const reel_id = reel.id;
        const commentRes = await fetch(`${BASE_URL}/${reel_id}/comments?access_token=${ACCESS_TOKEN}&fields=id,message,from,created_time`);
        const comments = await commentRes.json();

        if (comments.error) {
          // Log but don't crash — skip this reel
          console.error(`   ⚠️ Could not fetch comments for reel ${reel_id}: ${comments.error.message}`);
          continue;
        }

        if (comments.data) {
          for (const comment of comments.data) {
            // Skip if the comment is from the Page itself
            if (comment.from?.id === PAGE_ID) continue;

            const added = await queueComment(comment, reel_id, 'facebook');
            if (added) {
              globalAddedCount++;
              fbCount++;
            }
          }
        }
      }
    }
    processedPlatforms.push(`Facebook Reels (${fbCount} new)`);

    // --- PART 1b: Facebook Regular Post Comments (via /feed) ---
    // This catches any non-reel posts that might have comments
    console.log("📘 Fetching Facebook Feed post comments...");
    const fbFeedRes = await fetch(`${BASE_URL}/${PAGE_ID}/feed?access_token=${ACCESS_TOKEN}&limit=25`);
    const fbFeed = await fbFeedRes.json();

    let fbFeedCount = 0;
    if (fbFeed.data) {
      for (const post of fbFeed.data) {
        const post_id = post.id;
        const commentRes = await fetch(`${BASE_URL}/${post_id}/comments?access_token=${ACCESS_TOKEN}&fields=id,message,from,created_time`);
        const comments = await commentRes.json();

        if (comments.error) {
          // Reel feed entries will also fail here — skip silently (we already got them above)
          if (comments.error.code !== 200) {
            console.error(`   ⚠️ Comment fetch error for post ${post_id}: ${comments.error.message}`);
          }
          continue;
        }

        if (comments.data) {
          for (const comment of comments.data) {
            if (comment.from?.id === PAGE_ID) continue;

            const added = await queueComment(comment, post_id, 'facebook');
            if (added) {
              globalAddedCount++;
              fbFeedCount++;
            }
          }
        }
      }
    }
    if (fbFeedCount > 0) {
      processedPlatforms.push(`Facebook Feed (${fbFeedCount} new)`);
    }

    // --- PART 2: Instagram Comments ---
    console.log("📸 Fetching Instagram Media comments...");
    // We fetch the media and then the comments for each
    const igMediaRes = await fetch(`${BASE_URL}/${IG_ID}/media?access_token=${ACCESS_TOKEN}&limit=25`);
    const igMedia = await igMediaRes.json();

    let igCount = 0;
    if (igMedia.error) {
      console.error(`⚠️ Instagram media fetch error: ${igMedia.error.message}`);
    } else if (igMedia.data) {
      for (const media of igMedia.data) {
        const media_id = media.id;
        const commentRes = await fetch(`${BASE_URL}/${media_id}/comments?access_token=${ACCESS_TOKEN}&fields=id,text,username,timestamp`);
        const comments = await commentRes.json();

        if (comments.error) {
          console.error(`   ⚠️ Could not fetch comments for IG media ${media_id}: ${comments.error.message}`);
          continue;
        }

        if (comments.data) {
          for (const comment of comments.data) {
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
      video_title: platform === 'facebook' ? 'Facebook Reel' : 'Instagram Reel',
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
