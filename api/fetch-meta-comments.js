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

/**
 * Extracts a clean title and full context from Facebook / Instagram post descriptions.
 */
function extractPostContext(rawText, defaultFallbackTitle = 'Community Post') {
  if (!rawText || typeof rawText !== 'string' || rawText.trim() === '') {
    return {
      title: defaultFallbackTitle,
      description: 'No description provided.'
    };
  }

  const cleanText = rawText.trim();
  // Split into lines or sentences to extract headline
  const firstLine = cleanText.split(/\r?\n/)[0].trim();
  // Strip trailing hashtags or markdown artifacts for title
  const titleCandidate = firstLine.replace(/#\w+/g, '').replace(/[*_~`]/g, '').trim();
  const title = (titleCandidate.length > 3 ? titleCandidate : cleanText).substring(0, 120);

  return {
    title: title || defaultFallbackTitle,
    description: cleanText
  };
}

/**
 * Checks if a comment was already answered by the Page or is from the Page itself.
 */
function hasPageAlreadyReplied(comment, pageId, pageName = '') {
  // 1. Self-comment check
  if (comment.from?.id === pageId) return true;
  if (pageName && comment.from?.name && comment.from.name.toLowerCase() === pageName.toLowerCase()) return true;

  // 2. Check nested sub-comments / replies if available
  if (comment.comments && Array.isArray(comment.comments.data)) {
    for (const reply of comment.comments.data) {
      if (reply.from?.id === pageId) return true;
      if (pageName && reply.from?.name && reply.from.name.toLowerCase() === pageName.toLowerCase()) return true;
    }
  }

  // 3. Instagram replies structure check
  if (comment.replies && Array.isArray(comment.replies.data)) {
    for (const reply of comment.replies.data) {
      if (reply.username && pageName && reply.username.toLowerCase() === pageName.toLowerCase()) return true;
    }
  }

  return false;
}

/**
 * Quality & Spam Gatekeeper
 */
function isEligibleComment(text) {
  if (!text || typeof text !== 'string') return false;

  // 1. Length Filter (Skip if <= 2 words)
  const words = text.trim().split(/\s+/).filter(w => w.length > 0);
  if (words.length <= 2) return false;

  // 2. Spam & Link Filter
  const spamPattern = /http(s)?:\/\/|www\.|t\.me\/|whatsapp|crypto|invest|sub4sub|\.com|\.net|t\.co|bit\.ly/i;
  if (spamPattern.test(text)) return false;

  return true;
}

/**
 * Queue comment into Supabase idempotently with rich context.
 */
async function queueComment(comment, nodeContext, platform, channelId, channelName) {
  const text = comment.message || comment.text || "";
  const author = comment.from?.name || comment.username || "Anonymous";
  const commentId = comment.id;

  if (!isEligibleComment(text)) return false;

  const { data, error } = await supabase
    .from('comments_queue')
    .upsert([{
      comment_id: commentId,
      thread_id: commentId, // For Meta Graph API, we reply directly to the comment node
      author_name: author,
      original_text: text,
      scheduled_time: new Date().toISOString(),
      status: 'pending',
      retry_count: 0,
      video_id: nodeContext.id,
      video_title: nodeContext.title,
      video_description: nodeContext.description,
      platform: platform,
      target_channel_id: channelId,
      target_channel_name: channelName
    }], { onConflict: 'comment_id', ignoreDuplicates: true })
    .select();

  if (error) {
    console.error(`⚠️ DB error for ${platform} comment ${commentId}:`, error.message);
    return false;
  }
  
  return data && data.length > 0;
}

/**
 * Fetches comments with pagination for a specific post/reel node.
 */
async function fetchNodeCommentsWithPagination(nodeId, nodeContext, platform, channelId, channelName, maxPages = 3) {
  let newCount = 0;
  let nextUrl = `${BASE_URL}/${nodeId}/comments?access_token=${ACCESS_TOKEN}&fields=id,message,text,from,username,created_time,timestamp,comments{id,message,from},replies{id,text,username}&limit=50`;
  let page = 1;

  while (nextUrl && page <= maxPages) {
    try {
      const res = await fetch(nextUrl);
      const data = await res.json();

      if (data.error) {
        if (data.error.code !== 200) {
          console.error(`   ⚠️ Comment fetch error on ${nodeId}: ${data.error.message}`);
        }
        break;
      }

      if (!data.data || data.data.length === 0) break;

      for (const comment of data.data) {
        if (hasPageAlreadyReplied(comment, channelId, channelName)) {
          continue;
        }

        const added = await queueComment(comment, nodeContext, platform, channelId, channelName);
        if (added) {
          newCount++;
        }
      }

      nextUrl = data.paging?.next || null;
      page++;
    } catch (err) {
      console.error(`   ⚠️ Exception fetching comments page for ${nodeId}:`, err.message);
      break;
    }
  }

  return newCount;
}

async function fetchMetaComments() {
  console.log("🚀 Starting Meta (Facebook & Instagram) unified comment fetch...");
  let globalAddedCount = 0;
  let processedPlatforms = [];
  const seenNodeIds = new Set();

  if (!ACCESS_TOKEN) {
    console.error("❌ META_PAGE_ACCESS_TOKEN is missing in .env");
    return;
  }

  try {
    // 0. Fetch Page Details for accurate identity
    let pageName = "Hazy Insights";
    try {
      const pageInfoRes = await fetch(`${BASE_URL}/${PAGE_ID}?fields=id,name,username&access_token=${ACCESS_TOKEN}`);
      const pageInfo = await pageInfoRes.json();
      if (pageInfo.name) {
        pageName = pageInfo.name;
      }
    } catch (pErr) {
      console.warn("⚠️ Could not fetch dynamic page name, using default:", pageName);
    }
    console.log(`📘 Facebook Page Identity: "${pageName}" (ID: ${PAGE_ID})`);

    // --- PART 1: Facebook Video Reels (/video_reels) ---
    console.log("\n📘 [Facebook] 1/3 Fetching Video Reels...");
    let fbReelsCount = 0;
    try {
      const reelsRes = await fetch(`${BASE_URL}/${PAGE_ID}/video_reels?fields=id,description,created_time&limit=25&access_token=${ACCESS_TOKEN}`);
      const reelsData = await reelsRes.json();

      if (reelsData.error) {
        console.error(`⚠️ Facebook Reels fetch error: ${reelsData.error.message}`);
      } else if (reelsData.data) {
        console.log(`   Found ${reelsData.data.length} reels.`);
        for (const reel of reelsData.data) {
          seenNodeIds.add(reel.id);
          const context = {
            id: reel.id,
            ...extractPostContext(reel.description, 'Facebook Reel')
          };
          const added = await fetchNodeCommentsWithPagination(reel.id, context, 'facebook', PAGE_ID, pageName);
          fbReelsCount += added;
        }
      }
    } catch (err) {
      console.error("⚠️ Error processing Facebook Reels:", err.message);
    }
    if (fbReelsCount > 0) {
      globalAddedCount += fbReelsCount;
      processedPlatforms.push(`Facebook Reels (${fbReelsCount} new)`);
    }

    // --- PART 2: Facebook Published Posts & Feed (/published_posts) ---
    console.log("\n📘 [Facebook] 2/3 Fetching Published Posts & Feed...");
    let fbPostsCount = 0;
    try {
      const postsRes = await fetch(`${BASE_URL}/${PAGE_ID}/published_posts?fields=id,message,story,created_time&limit=25&access_token=${ACCESS_TOKEN}`);
      const postsData = await postsRes.json();

      if (postsData.error) {
        console.error(`⚠️ Facebook Posts fetch error: ${postsData.error.message}`);
      } else if (postsData.data) {
        console.log(`   Found ${postsData.data.length} published posts.`);
        for (const post of postsData.data) {
          if (seenNodeIds.has(post.id)) continue;
          seenNodeIds.add(post.id);

          const rawText = post.message || post.story || "";
          const context = {
            id: post.id,
            ...extractPostContext(rawText, 'Facebook Post')
          };
          const added = await fetchNodeCommentsWithPagination(post.id, context, 'facebook', PAGE_ID, pageName);
          fbPostsCount += added;
        }
      }
    } catch (err) {
      console.error("⚠️ Error processing Facebook Posts:", err.message);
    }
    if (fbPostsCount > 0) {
      globalAddedCount += fbPostsCount;
      processedPlatforms.push(`Facebook Posts (${fbPostsCount} new)`);
    }

    // --- PART 3: Facebook Published Videos (/videos) ---
    console.log("\n📘 [Facebook] 3/3 Fetching Published Videos...");
    let fbVideosCount = 0;
    try {
      const videosRes = await fetch(`${BASE_URL}/${PAGE_ID}/videos?fields=id,title,description,created_time&limit=25&access_token=${ACCESS_TOKEN}`);
      const videosData = await videosRes.json();

      if (videosData.error) {
        console.error(`⚠️ Facebook Videos fetch error: ${videosData.error.message}`);
      } else if (videosData.data) {
        for (const video of videosData.data) {
          if (seenNodeIds.has(video.id)) continue;
          seenNodeIds.add(video.id);

          const rawText = (video.title ? `${video.title}\n\n` : '') + (video.description || '');
          const context = {
            id: video.id,
            ...extractPostContext(rawText, video.title || 'Facebook Video')
          };
          const added = await fetchNodeCommentsWithPagination(video.id, context, 'facebook', PAGE_ID, pageName);
          fbVideosCount += added;
        }
      }
    } catch (err) {
      console.error("⚠️ Error processing Facebook Videos:", err.message);
    }
    if (fbVideosCount > 0) {
      globalAddedCount += fbVideosCount;
      processedPlatforms.push(`Facebook Videos (${fbVideosCount} new)`);
    }

    // --- PART 4: Instagram Comments (/media) ---
    if (IG_ID) {
      console.log("\n📸 [Instagram] Fetching Instagram Media comments...");
      let igCount = 0;
      try {
        const igMediaRes = await fetch(`${BASE_URL}/${IG_ID}/media?fields=id,caption,media_type,timestamp&limit=25&access_token=${ACCESS_TOKEN}`);
        const igMedia = await igMediaRes.json();

        if (igMedia.error) {
          console.error(`⚠️ Instagram media fetch error: ${igMedia.error.message}`);
        } else if (igMedia.data) {
          console.log(`   Found ${igMedia.data.length} Instagram media items.`);
          for (const media of igMedia.data) {
            const context = {
              id: media.id,
              ...extractPostContext(media.caption || '', 'Instagram Reel')
            };
            const added = await fetchNodeCommentsWithPagination(media.id, context, 'instagram', IG_ID, pageName);
            igCount += added;
          }
        }
      } catch (err) {
        console.error("⚠️ Error processing Instagram Media:", err.message);
      }
      if (igCount > 0) {
        globalAddedCount += igCount;
        processedPlatforms.push(`Instagram (${igCount} new)`);
      }
    }

    console.log(`\n🏁 Finished Meta Fetch. Total new comments queued: ${globalAddedCount}`);

    if (globalAddedCount > 0) {
      const fields = [
        { name: 'Platforms Checked', value: processedPlatforms.join('\n'), inline: false },
        { name: 'Total New Comments Queued', value: globalAddedCount.toString(), inline: false }
      ];
      await sendDiscordEmbed('📥 Meta Comment Fetch Report', `Successfully fetched and queued comments from Facebook and Instagram with full contextual data.`, COLORS.BLUE, fields);
    }

  } catch (error) {
    console.error("❌ Meta Fetch Error:", error.message);
    await sendDiscordEmbed('⚠️ Meta Fetch Error', `Error processing Meta comments: ${error.message}`, COLORS.RED);
  }
}

if (require.main === module) {
  fetchMetaComments();
}

module.exports = { fetchMetaComments, extractPostContext, hasPageAlreadyReplied, isEligibleComment };

