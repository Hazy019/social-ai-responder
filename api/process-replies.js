require('dotenv').config();
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');
const { google } = require('googleapis');
const { createClient } = require('@supabase/supabase-js');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { buildReplyPrompt } = require('./master-prompt');
const { sendDiscordEmbed, COLORS } = require('./notifier');
const fs = require('fs');
const { chromium } = require('playwright-extra');
const stealth = require('puppeteer-extra-plugin-stealth')();

chromium.use(stealth);

// Utility to convert Netscape cookie file to Playwright format
function parseNetscapeCookies(filePath) {
    if (!fs.existsSync(filePath)) return [];
    const content = fs.readFileSync(filePath, 'utf8');
    const cookies = [];
    
    const lines = content.split('\n');
    for (const line of lines) {
        if (!line || line.startsWith('#') || line.trim() === '') continue;
        
        const parts = line.split('\t');
        if (parts.length >= 7) {
            let domain = parts[0];
            if (domain.startsWith('#HttpOnly_')) domain = domain.substring(10);
            
            cookies.push({
                domain: domain,
                path: parts[2],
                secure: parts[3] === 'TRUE',
                expires: parseInt(parts[4], 10),
                name: parts[5],
                value: parts[6].trim()
            });
        }
    }
    return cookies;
}

// Helper function to pause the script so we don't hit the Gemini API rate limit
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function isTransientFetchError(err) {
  if (!err) return false;
  const text = `${err.message || ''} ${err.details || ''} ${err.cause?.message || ''} ${err.cause?.code || ''}`.toLowerCase();
  return (
    text.includes('fetch failed') ||
    text.includes('econnreset') ||
    text.includes('etimedout') ||
    text.includes('enotfound') ||
    text.includes('eai_again') ||
    text.includes('enetunreach') ||
    text.includes('socket hang up') ||
    text.includes('connect timeout')
  );
}

async function withSupabaseRetry(operation, label = 'Supabase query', maxAttempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await operation();
      if (result && result.error) {
        if (attempt < maxAttempts && isTransientFetchError(result.error)) {
          const waitMs = attempt * 2000;
          console.warn(`⚠️ ${label} failed (attempt ${attempt}/${maxAttempts}): ${result.error.message}. Retrying in ${waitMs / 1000}s...`);
          await delay(waitMs);
          continue;
        }
        return result;
      }
      return result;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts && isTransientFetchError(err)) {
        const waitMs = attempt * 2000;
        console.warn(`⚠️ ${label} threw (attempt ${attempt}/${maxAttempts}): ${err.message}. Retrying in ${waitMs / 1000}s...`);
        await delay(waitMs);
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

// 1. Initialize Clients
const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/^["']|["']$/g, '');
const supabaseKey = (process.env.SUPABASE_SERVICE_KEY || '').trim().replace(/^["']|["']$/g, '');
const supabase = createClient(supabaseUrl, supabaseKey);
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

async function getAccountMap() {
  const tokens = (process.env.YOUTUBE_REFRESH_TOKENS || process.env.YOUTUBE_REFRESH_TOKEN || '').split(',').filter(t => !!t);
  const accountMap = {};

  for (const token of tokens) {
    try {
      const oauth2Client = new google.auth.OAuth2(
        process.env.YOUTUBE_CLIENT_ID,
        process.env.YOUTUBE_CLIENT_SECRET
      );
      oauth2Client.setCredentials({ refresh_token: token.trim() });
      const youtube = google.youtube({ version: 'v3', auth: oauth2Client });
      
      const channelInfo = await youtube.channels.list({ part: 'id', mine: true });
      if (channelInfo.data.items && channelInfo.data.items.length > 0) {
        const channelId = channelInfo.data.items[0].id;
        accountMap[channelId] = youtube;
      }
    } catch (e) {
      console.error(`⚠️ Could not initialize account for token ${token.substring(0, 10)}...: ${e.message}`);
    }
  }
  return accountMap;
}

async function processReplies() {
  console.log('🤖 Bot waking up to check the queue...');
  let successfulReplies = 0;
  let failedReplies = 0;

  try {
    const accountMap = await getAccountMap();
    const availableChannelIds = Object.keys(accountMap);

    if (availableChannelIds.length === 0) {
      console.error('⚠️ No valid YouTube accounts found. Continuing for Meta/TikTok only.');
    }

    // 2. Fetch comments that are ready
    const { data: pendingComments, error } = await withSupabaseRetry(
      () => supabase
        .from('comments_queue')
        .select('*')
        .eq('status', 'pending')
        .lte('scheduled_time', new Date().toISOString())
        .or('retry_count.lt.3,retry_count.is.null')
        .order('created_at', { ascending: true }) // Oldest first
        .limit(100), // Increased to 100 to scale with multiple platforms
      'Fetch pending comments'
    );

    if (error) throw error;

    if (!pendingComments || pendingComments.length === 0) {
      console.log('💤 No comments ready. Going back to sleep.');
      return;
    }

    console.log(`🚀 Found ${pendingComments.length} comment(s) ready to process!`);

    for (const comment of pendingComments) {
      try {
        console.log(`\n💬 Processing comment from ${comment.author_name}...`);

        // Identify the correct YouTube client (if applicable)
        let youtube = null;
        const platform = comment.platform || 'youtube';

        if (platform === 'youtube') {
          youtube = accountMap[comment.target_channel_id];
          
          // Fallback ONLY for legacy comments without target_channel_id
          if (!youtube) {
            if (!comment.target_channel_id && availableChannelIds.length > 0) {
              console.log(`⚠️ Legacy comment found without target_channel_id. Using first available account.`);
              youtube = accountMap[availableChannelIds[0]];
            } else {
              throw new Error(`Authentication token missing or invalid for YouTube channel ${comment.target_channel_id || 'UNKNOWN'}`);
            }
          }
        }

        // STEP A: Lock the comment
        const { error: lockError } = await supabase
          .from('comments_queue')
          .update({ status: 'processing' })
          .eq('id', comment.id);
        if (lockError) throw lockError;

        // STEP B: Generate AI Response
        const modelsToTry = ["gemini-2.5-flash", "gemini-3-flash-preview", "gemini-2.0-flash"];
        let aiReplyText = "";
        let successfulModel = "";

        for (const modelName of modelsToTry) {
          try {
            console.log(`🤖 Attempting generation with ${modelName}...`);
            const model = genAI.getGenerativeModel({ model: modelName });
            const prompt = buildReplyPrompt(
              comment.author_name, 
              comment.original_text,
              comment.video_title,
              comment.video_description,
              comment.target_channel_name,
              comment.target_channel_id,
              platform
            );

            const result = await model.generateContent(prompt);
            aiReplyText = result.response.text().trim();
            if (aiReplyText) {
              successfulModel = modelName;
              break; 
            }
          } catch (modelError) {
            console.error(`⚠️ ${modelName} failed:`, modelError.message);
          }
        }

        if (!aiReplyText) throw new Error("All models failed to return a response.");
        console.log(`🧠 AI Response (${successfulModel}): "${aiReplyText}"`);

        // STEP C: Post Reply to correct Platform
        let newCommentId = "";

        if (platform === 'youtube') {
          const ytResponse = await youtube.comments.insert({
            part: 'snippet',
            requestBody: {
              snippet: {
                parentId: comment.thread_id,
                textOriginal: aiReplyText
              }
            }
          });
          newCommentId = ytResponse.data.id;
        } else if (platform === 'tiktok') {
          console.log('📱 Using Playwright to post TikTok reply...');
          const browser = await chromium.launch({ headless: true });
          try {
            const context = await browser.newContext();
            const cookies = parseNetscapeCookies('./tiktok_cookies.txt');
            await context.addCookies(cookies);
            const page = await context.newPage();
            
            // Navigate to the video URL stored in thread_id
            await page.goto(comment.thread_id, { waitUntil: 'domcontentloaded', timeout: 60000 });
            await page.waitForTimeout(5000); // wait for page to load
            
            // Post a top-level comment tagging the user for highest reliability
            const commentInputSelector = 'div[data-e2e="comment-input"]';
            await page.waitForSelector(commentInputSelector, { timeout: 15000 });
            await page.click(commentInputSelector);
            
            const replyWithTag = `@${comment.author_name} ${aiReplyText}`;
            await page.keyboard.type(replyWithTag, { delay: 50 });
            await page.waitForTimeout(1000);
            
            // Click the post button
            const postButtonSelector = 'div[data-e2e="comment-post"]';
            await page.click(postButtonSelector);
            await page.waitForTimeout(3000); // Wait for comment to actually post
            
            newCommentId = `tt_${Date.now()}`;
          } finally {
            await browser.close();
          }
        } else {
          const ACCESS_TOKEN = (process.env.META_PAGE_ACCESS_TOKEN || '').replace(/^["']|["']$/g, '');
          if (!ACCESS_TOKEN) {
            throw new Error(`META_PAGE_ACCESS_TOKEN missing for ${platform} reply`);
          }
          const BASE_URL = "https://graph.facebook.com/v20.0";
          
          // Facebook uses /comments, Instagram uses /replies
          const endpoint = platform === 'facebook' ? 'comments' : 'replies';
          
          const metaRes = await fetch(`${BASE_URL}/${comment.comment_id}/${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: aiReplyText,
              access_token: ACCESS_TOKEN
            })
          });
          
          const metaData = await metaRes.json();
          if (metaData.error) {
            const errCode = metaData.error.code;
            const subCode = metaData.error.error_subcode;
            const errMsg = metaData.error.message;
            throw new Error(`Meta API Error (Code: ${errCode}, Sub: ${subCode}): ${errMsg}`);
          }
          if (!metaData.id) {
            throw new Error(`Meta API returned no comment ID: ${JSON.stringify(metaData)}`);
          }
          newCommentId = metaData.id;
        }

        // STEP D: Mark as completed
        const { error: completeError } = await supabase
          .from('comments_queue')
          .update({ 
            status: 'replied'
          })
          .eq('id', comment.id);
        if (completeError) throw completeError;

        console.log(`✅ Reply successfully posted! (ID: ${newCommentId})`);
        successfulReplies++;

      } catch (innerError) {
        console.error(`⚠️ Error with comment ${comment.id}:`, innerError.message);
        
        const newRetryCount = (comment.retry_count || 0) + 1;
        const newStatus = newRetryCount >= 3 ? 'failed' : 'pending';

        const { error: retryError } = await supabase
          .from('comments_queue')
          .update({ 
            status: newStatus,
            retry_count: newRetryCount 
          })
          .eq('id', comment.id);
        if (retryError) console.error(`⚠️ Failed to update retry status for comment ${comment.id}:`, retryError.message);

        // DISCORD ALERT: If it just failed for the 3rd time
        if (newStatus === 'failed') {
          failedReplies++;
          await sendDiscordEmbed(
            '🚨 Reply Failed', 
            `Failed to reply to **${comment.author_name}** after 3 attempts.\n**Error:** ${innerError.message}`, 
            COLORS.RED
          );
        }
      }

      console.log('⏳ Waiting 5 seconds for rate limits...');
      await delay(5000);
    }

    console.log('\n🎉 Finished processing the batch!');

    const fields = [
      { name: '✅ Successfully Replied', value: successfulReplies.toString(), inline: true },
      { name: '❌ Failed Replies', value: failedReplies.toString(), inline: true },
      { name: '📋 Total Attempted', value: pendingComments.length.toString(), inline: false }
    ];
    await sendDiscordEmbed('✅ Comment Processing Report', `Finished processing batch of comments.`, COLORS.GREEN, fields);

  } catch (error) {
    const extraDetails = [error.details, error.cause?.code, error.cause?.message].filter(Boolean).join(' | ');
    const fullMessage = extraDetails ? `${error.message} (${extraDetails})` : error.message;
    console.error('❌ Critical System Error:', fullMessage);
    await sendDiscordEmbed('🚨 Critical System Error', `Youtube-ai-bot encountered a critical failure.\n**Error:** ${fullMessage}`, COLORS.RED);
    process.exit(1);
  }
}

processReplies();