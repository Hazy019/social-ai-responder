# Multi-Platform AI Community Responder

[![Node.js](https://img.shields.io/badge/Node.js-20.x-green.svg)](https://nodejs.org/)
[![AI Engine](https://img.shields.io/badge/AI-Google_Gemini-blue.svg)](https://ai.google.dev/)
[![Automation](https://img.shields.io/badge/Automation-Playwright-orange.svg)](https://playwright.dev/)
[![Database](https://img.shields.io/badge/Database-Supabase-3ECF8E.svg)](https://supabase.com/)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A professional-grade, modular, and idempotent automation suite for cross-platform community engagement. This system monitors, analyzes, and replies to comments across **YouTube**, **Facebook**, **Instagram**, and **TikTok** using advanced AI and browser automation.

---

## Key Features

- **Multi-Platform Integration:** Unified pipeline for YouTube (Official API), Meta (Graph API), and TikTok (Playwright Automation).
- **Creator-First AI Voice:** Powered by Google Gemini. Adopts the authentic, humble, and grateful voice of the individual content creator (using "I", "me", "my" instead of corporate "we/us").
- **Humble Criticism Handling:** Specialized response routing for complaints or negative comments (such as missing information, unrecommendations, or platform frustrations). Responds with professional courtesy and humility.
- **Smart Nested Reply Filtering:** Avoids thread spam by skipping nested comments on YouTube unless they explicitly mention or tag the channel name/handle.
- **Security First:** Hardened defense against prompt injection and identity leaks (never admits to being AI, bans common AI words like "delve", "tapestry", etc.).
- **Idempotent Queuing:** High-reliability Supabase (PostgreSQL) backend ensures no comment is ever replied to twice.
- **Invisible Browser Automation:** Uses Playwright with Stealth plugins to handle TikTok engagement without official API restrictions.
- **Real-Time Monitoring:** Beautifully color-coded Discord notifications (Red for YouTube, Blue for Meta, Pink for TikTok).
- **CI/CD Optimized:** Fully automated via GitHub Actions with smart caching and rate-limit handling.

---

## Technology Stack

| Component | Technology |
| :--- | :--- |
| **Language** | Node.js (v20+) |
| **AI Brain** | Google Gemini 1.5 Flash / 2.0 Flash Cascade |
| **Automation** | Playwright (Stealth Mode) for TikTok |
| **APIs** | YouTube Data v3, Meta Graph v20.0 |
| **Database** | Supabase (PostgreSQL) |
| **Deployment** | GitHub Actions (Scheduled Workflows) |

---

## Project Architecture

- `api/fetch-comments.js` — YouTube ingestion worker.
- `api/fetch-meta-comments.js` — Facebook & Instagram ingestion worker.
- `api/fetch-tiktok-comments.js` — TikTok browser-based ingestion worker.
- `api/process-replies.js` — The "Brain." Generates AI responses and routes them to the correct platform.
- `api/master-prompt.js` — Multi-platform persona and brand voice configuration.
- `api/notifier.js` — Discord webhook notification engine.

---

## Installation & Setup

### 1. Local Environment
```bash
# Install dependencies
npm install

# Install Playwright browser engine
npx playwright install chromium
```

### 2. Configuration (`.env`)
Create a `.env` file in the root directory:
```env
# AI & Database
GEMINI_API_KEY=your_key
SUPABASE_URL=your_url
SUPABASE_SERVICE_KEY=your_service_key

# YouTube
YOUTUBE_CLIENT_ID=your_id
YOUTUBE_CLIENT_SECRET=your_secret
YOUTUBE_REFRESH_TOKENS=token1,token2

# Meta (Facebook/Instagram)
META_PAGE_ACCESS_TOKEN=your_token
META_PAGE_ID=your_id
META_INSTAGRAM_ID=your_ig_id

# TikTok & Discord
TIKTOK_HANDLE=hazy5936
DISCORD_WEBHOOK_URL=your_webhook
```

---

## Automation Schedule

The bot is configured to run every 4 hours automatically:
- **00:00**, **04:00**, **08:00**, **12:00**, **16:00**, **20:00** (Local Time)

To trigger manually via terminal:
```bash
# Fetch comments from all platforms
npm run fetch        # YouTube
npm run fetch-meta   # Facebook/Instagram
npm run fetch-tiktok # TikTok

# Generate AI replies and post
npm run process
```

---

## Security & Best Practices

- **TikTok Cookies:** Never commit `tiktok_cookies.txt`. It is automatically injected from GitHub Secrets during CI/CD execution.

- **Identity:** The `master-prompt.js` enforces a strict "no-AI" disclosure policy.
- **Rate Limiting:** Mandatory 5-15s delays are implemented between AI generations to respect free-tier quota limits.

---

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
