require('dotenv').config();
const fs = require('fs');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const { chromium } = require('playwright-extra');
const stealth = require('puppeteer-extra-plugin-stealth')();
const { sendDiscordEmbed, COLORS } = require('./notifier');

chromium.use(stealth);

const supabase = createClient(
  process.env.SUPABASE_URL, 
  process.env.SUPABASE_SERVICE_KEY
);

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

const TIKTOK_HANDLE = process.env.TIKTOK_HANDLE || 'hazy5936';

async function fetchTikTokComments() {
    console.log("🚀 Starting TikTok comment fetch...");
    let globalAddedCount = 0;
    
    const cookies = parseNetscapeCookies('./tiktok_cookies.txt');
    if (cookies.length === 0) {
        console.error("❌ No cookies found in tiktok_cookies.txt");
        await sendDiscordEmbed('⚠️ TikTok Fetch Error', 'No cookies found in tiktok_cookies.txt. Please verify your GitHub Secret or local file.', COLORS.RED);
        return;
    }

    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    await context.addCookies(cookies);
    const page = await context.newPage();

    try {
        console.log(`📱 Navigating to TikTok Profile: @${TIKTOK_HANDLE}`);
        await page.goto(`https://www.tiktok.com/@${TIKTOK_HANDLE}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForTimeout(5000); // Wait for page to settle

        // Get latest 3 videos
        const videoLinks = await page.evaluate(() => {
            const links = Array.from(document.querySelectorAll('a[href*="/video/"]'));
            return links.map(a => a.href).slice(0, 3);
        });

        if (videoLinks.length === 0) {
            console.log("⚠️ No videos found on the profile.");
        } else {
            console.log(`🎥 Found ${videoLinks.length} recent videos. Checking for comments...`);
        }

        for (const videoUrl of videoLinks) {
            console.log(`\n🔍 Checking video: ${videoUrl}`);
            const videoIdMatch = videoUrl.match(/\/video\/(\d+)/);
            const videoId = videoIdMatch ? videoIdMatch[1] : 'unknown';

            await page.goto(videoUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
            await page.waitForTimeout(5000); // wait for comments to load

            // Scrape comments from the page
            // TikTok DOM changes, but typically comments have author links and text
            const comments = await page.evaluate(() => {
                const results = [];
                // This selector looks for the comment container
                const commentNodes = document.querySelectorAll('div[class*="DivCommentItemContainer"]');
                
                commentNodes.forEach(node => {
                    try {
                        const authorEl = node.querySelector('a[class*="StyledAuthorAnchor"]');
                        const textEl = node.querySelector('p[data-e2e="comment-level-1"]');
                        
                        if (authorEl && textEl) {
                            const author = authorEl.innerText.trim();
                            const text = textEl.innerText.trim();
                            results.push({ author, text });
                        }
                    } catch (e) {
                        // ignore errors on individual nodes
                    }
                });
                return results;
            });

            console.log(`   Found ${comments.length} comments on the page.`);

            for (const c of comments) {
                // Skip if author is us
                if (c.author.toLowerCase() === TIKTOK_HANDLE.toLowerCase()) continue;

                // 1. Length Filter (Skip if <= 2 words)
                const wordCount = c.text.trim().split(/\s+/).length;
                if (wordCount <= 2) continue;

                // 2. Spam Filter
                const spamPattern = /http(s)?:\/\/|www\.|t\.me\/|whatsapp|crypto|invest|sub4sub|\.com|\.net/i;
                if (spamPattern.test(c.text)) continue;

                // Create a synthetic ID since we don't have the exact backend ID
                const syntheticId = crypto.createHash('md5').update(`${videoId}_${c.author}_${c.text}`).digest('hex');

                const { data, error } = await supabase
                    .from('comments_queue')
                    .upsert([{
                        comment_id: syntheticId,
                        thread_id: videoUrl, // We store the video URL here so we know where to go to reply
                        author_name: c.author,
                        original_text: c.text,
                        scheduled_time: new Date().toISOString(),
                        status: 'pending',
                        retry_count: 0,
                        video_id: videoId,
                        video_title: 'TikTok Video',
                        platform: 'tiktok',
                        target_channel_id: `tiktok_${TIKTOK_HANDLE}`,
                        target_channel_name: 'TikTok - Hazy'
                    }], { onConflict: 'comment_id', ignoreDuplicates: true })
                    .select();

                if (error) {
                    console.error(`⚠️ DB error for TikTok comment ${syntheticId}:`, error.message);
                } else if (data && data.length > 0) {
                    console.log(`   ✅ New comment queued: "${c.text.substring(0, 30)}..." by ${c.author}`);
                    globalAddedCount++;
                }
            }
        }

        console.log(`\n🏁 Finished TikTok Fetch. Total new comments: ${globalAddedCount}`);

        if (globalAddedCount > 0) {
            const fields = [
                { name: 'Total New Comments Queued', value: globalAddedCount.toString(), inline: false }
            ];
            await sendDiscordEmbed('📥 TikTok Comment Fetch Report', `Successfully fetched and queued comments from TikTok.`, COLORS.PINK, fields);
        }

    } catch (error) {
        console.error("❌ TikTok Fetch Error:", error.message);
        await sendDiscordEmbed('⚠️ TikTok Fetch Error', `Error processing TikTok comments: ${error.message}`, COLORS.RED);
    } finally {
        await browser.close();
    }
}

fetchTikTokComments();
