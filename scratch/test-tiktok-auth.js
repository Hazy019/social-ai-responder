const fs = require('fs');
const { chromium } = require('playwright-extra');
const stealth = require('puppeteer-extra-plugin-stealth')();

chromium.use(stealth);

// Utility to convert Netscape cookie file (from extensions) to Playwright format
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

async function testTikTokAuth() {
    console.log('🚀 Launching headless browser...');
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    
    // Load cookies
    console.log('🍪 Loading cookies from tiktok_cookies.txt...');
    const cookies = parseNetscapeCookies('./tiktok_cookies.txt');
    if (cookies.length === 0) {
        console.error('❌ No cookies found. Please check your tiktok_cookies.txt file.');
        await browser.close();
        return;
    }
    
    await context.addCookies(cookies);
    const page = await context.newPage();
    
    console.log('🌐 Navigating to TikTok (https://www.tiktok.com/@hazy5936)...');
    await page.goto('https://www.tiktok.com/@hazy5936', { waitUntil: 'domcontentloaded' });
    
    // Wait for a bit to let the page settle
    await page.waitForTimeout(5000);
    
    // Check if we are logged in by looking for a login button or the profile avatar
    const title = await page.title();
    console.log(`Title: ${title}`);
    
    // Save a screenshot to verify
    await page.screenshot({ path: './scratch/tiktok_auth_test.png' });
    console.log('📸 Saved screenshot to ./scratch/tiktok_auth_test.png');
    
    console.log('✅ Test complete. Please check the screenshot to verify if it loaded correctly without a captcha/block.');
    await browser.close();
}

testTikTokAuth().catch(console.error);
