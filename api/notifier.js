/**
 * Discord Webhook Notifier
 * Sends alerts and rich embeds to Discord.
 */

// Colors for Embeds
const COLORS = {
  BLUE: 3447003,
  GREEN: 5763719,
  RED: 15548997,
  PINK: 16711808
};

async function sendDiscordEmbed(title, description, color, fields = []) {
  const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
  
  if (!webhookUrl) {
    console.error('⚠️ DISCORD_WEBHOOK_URL not found in Environment Variables. Skipping embed notification.');
    return;
  }

  try {
    const payload = {
      embeds: [{
        title: title,
        description: description,
        color: color,
        fields: fields,
        timestamp: new Date().toISOString()
      }]
    };

    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      console.error(`❌ Discord Webhook failed: ${response.status} ${response.statusText}`);
    } else {
      console.log('🔔 Discord embed sent successfully.');
    }
  } catch (error) {
    console.error('❌ Error sending Discord embed:', error.message);
  }
}

async function sendDiscordAlert(message) {
  // Use a Red embed for alerts to keep backward compatibility
  await sendDiscordEmbed('🚨 Critical Alert', message, COLORS.RED);
}

module.exports = { sendDiscordAlert, sendDiscordEmbed, COLORS };
