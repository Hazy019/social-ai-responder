/**
 * Discord Webhook Notifier
 * Sends alerts to Discord when the bot encounters errors.
 */

async function sendDiscordAlert(message) {
  const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
  
  if (!webhookUrl) {
    console.error('⚠️ DISCORD_WEBHOOK_URL not found in .env. Skipping notification.');
    return;
  }

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        content: message,
      }),
    });

    if (!response.ok) {
      console.error(`❌ Discord Webhook failed: ${response.status} ${response.statusText}`);
    } else {
      console.log('🔔 Discord alert sent successfully.');
    }
  } catch (error) {
    console.error('❌ Error sending Discord alert:', error.message);
  }
}

module.exports = { sendDiscordAlert };
