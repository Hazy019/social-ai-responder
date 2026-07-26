require('dotenv').config();
const { google } = require('googleapis');
const { createClient } = require('@supabase/supabase-js');
const { sendDiscordEmbed, COLORS } = require('./notifier');

// 1. Connect to Supabase
const supabase = createClient(
  process.env.SUPABASE_URL, 
  process.env.SUPABASE_SERVICE_KEY
);

// 2. Setup YouTube Auth Base
const oauth2ClientBase = new google.auth.OAuth2(
  process.env.YOUTUBE_CLIENT_ID,
  process.env.YOUTUBE_CLIENT_SECRET
);

// 3. The upgraded channel-wide function
async function fetchAllAccounts() {
  const tokens = (process.env.YOUTUBE_REFRESH_TOKENS || process.env.YOUTUBE_REFRESH_TOKEN || '').split(',').filter(t => !!t);
  
  if (tokens.length === 0) {
    console.error('❌ No YouTube Refresh Tokens found in Environment Variables');
    await sendDiscordEmbed('🚨 Configuration Error', 'No YouTube Refresh Tokens found in Environment Variables. Fetch process aborted.', COLORS.RED);
    process.exit(1);
  }

  let globalAddedCount = 0;
  let processedChannels = [];

  console.log(`🚀 Starting fetch for ${tokens.length} account(s)...\n`);

  for (const token of tokens) {
    try {
      console.log(`--- Processing Account Token: ${token.substring(0, 10)}... ---`);
      
      const oauth2Client = new google.auth.OAuth2(
        process.env.YOUTUBE_CLIENT_ID,
        process.env.YOUTUBE_CLIENT_SECRET
      );
      oauth2Client.setCredentials({ refresh_token: token.trim() });
      const youtube = google.youtube({ version: 'v3', auth: oauth2Client });

      console.log('🔍 Looking up Channel ID...');
      const channelInfo = await youtube.channels.list({
        part: 'id,snippet',
        mine: true
      });

      if (!channelInfo.data.items || channelInfo.data.items.length === 0) {
        console.log('❌ Could not find a YouTube channel attached to this token.');
        continue;
      }

      const myChannelId = channelInfo.data.items[0].id;
      const myChannelName = channelInfo.data.items[0].snippet.title;
      console.log(`✅ Found Channel: ${myChannelName} (${myChannelId})`);

      // Step B: Fetch comments for the entire channel
      const response = await youtube.commentThreads.list({
        part: 'snippet,replies',
        allThreadsRelatedToChannelId: myChannelId, 
        maxResults: 50, 
        order: 'time'
      });

      const comments = response.data.items;
      if (!comments || comments.length === 0) {
        console.log('No recent comments found on this channel.');
        continue;
      }

      // --- Fetch Video Metadata ---
      const videoIds = [...new Set(comments.map(item => item.snippet.videoId).filter(id => !!id))];
      const videoMap = {};
      
      if (videoIds.length > 0) {
        const videoResponse = await youtube.videos.list({
          part: 'snippet',
          id: videoIds.join(',')
        });
        
        videoResponse.data.items.forEach(video => {
          videoMap[video.id] = {
            title: video.snippet.title,
            description: video.snippet.description ? video.snippet.description.substring(0, 500) : ''
          };
        });
      }

      let addedCount = 0;

      for (const item of comments) {
        const topComment = item.snippet.topLevelComment.snippet;
        const commentId = item.id;
        const videoId = item.snippet.videoId;
        
        // Combine top comment and any nested replies into one array
        let allCommentsInThread = [
          {
            id: commentId,
            snippet: topComment
          }
        ];

        if (item.replies && item.replies.comments) {
          item.replies.comments.forEach(reply => {
            allCommentsInThread.push({
              id: reply.id,
              snippet: reply.snippet
            });
          });
        }

        for (const c of allCommentsInThread) {
          const commentSnippet = c.snippet;
          if (commentSnippet.authorChannelId?.value === myChannelId) continue;

          const textOriginal = commentSnippet.textOriginal || '';

          // Skip replies that don't tag/mention the channel
          const isReply = c.id !== commentId;
          if (isReply) {
            const channelNameNoSpaces = myChannelName.replace(/\s+/g, '');
            const channelNameWithUnderscore = myChannelName.replace(/\s+/g, '_');
            const tagRegex = new RegExp(`@${channelNameNoSpaces}|@${channelNameWithUnderscore}|${myChannelName}`, 'i');
            if (!tagRegex.test(textOriginal)) {
              console.log(`   ⏭️ Skipped reply that doesn't tag the channel: "${textOriginal.substring(0, 30)}..."`);
              continue;
            }
          }

          // 1. Length Filter (Skip if <= 2 words)
          const wordCount = textOriginal.trim().split(/\s+/).length;
          if (wordCount <= 2) {
            console.log(`   ⏭️ Skipped short comment: "${textOriginal}"`);
            continue;
          }

          // 2. Spam & Link Filter
          const spamPattern = /http(s)?:\/\/|www\.|t\.me\/|whatsapp|crypto|invest|sub4sub|\.com|\.net/i;
          if (spamPattern.test(textOriginal)) {
            console.log(`   🛑 Skipped spam/link comment: "${textOriginal.substring(0, 30)}..."`);
            continue;
          }

          const videoInfo = videoMap[videoId] || { title: 'Unknown Video', description: '' };
          const scheduledTime = new Date();

          const { data, error } = await supabase
            .from('comments_queue')
            .upsert([{
              comment_id: c.id,
              thread_id: commentId, // Keep original thread ID so we reply in the right place
              author_name: commentSnippet.authorDisplayName,
              original_text: commentSnippet.textOriginal,
              scheduled_time: scheduledTime.toISOString(),
              status: 'pending',
              retry_count: 0,
              video_id: videoId,
              video_title: videoInfo.title,
              video_description: videoInfo.description,
              target_channel_id: myChannelId,
              target_channel_name: myChannelName // NEW: Store channel name
            }], { onConflict: 'comment_id', ignoreDuplicates: true })
            .select();

          if (error) {
            console.error(`⚠️ DB error for comment ${c.id}:`, error.message);
          } else if (data && data.length > 0) {
            console.log(`   ✅ New comment queued: "${commentSnippet.textOriginal.substring(0, 20)}..." (Video: ${videoInfo.title})`);
            addedCount++;
          }
        }
      }

      console.log(`\n✨ Finished ${myChannelName}! Added ${addedCount} new comments.\n`);
      globalAddedCount += addedCount;
      processedChannels.push(`${myChannelName} (${addedCount} new)`);

    } catch (error) {
      console.error(`❌ Error processing account:`, error.message);
      await sendDiscordEmbed('⚠️ Account Fetch Error', `Error processing an account: ${error.message}`, COLORS.RED);
    }
  }

  console.log('🏁 All accounts processed.');
  
  // Send the Fetch Report Embed
  if (processedChannels.length > 0) {
    const fields = [
      { name: 'Channels Checked', value: processedChannels.join('\n') || 'None', inline: false },
      { name: 'Total New Comments Queued', value: globalAddedCount.toString(), inline: false }
    ];
    await sendDiscordEmbed('📥 Comment Fetch Report', `Successfully fetched and queued comments for processing.`, COLORS.BLUE, fields);
  }
}

fetchAllAccounts();