require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

async function checkPlatforms() {
  console.log('Checking platform counts...');
  const { data: allData, error } = await supabase
    .from('comments_queue')
    .select('platform, status');

  if (error) {
    console.error('Error fetching data:', error.message);
    return;
  }

  const counts = {};
  for (const row of allData) {
    const key = `${row.platform || 'youtube'}:${row.status}`;
    counts[key] = (counts[key] || 0) + 1;
  }

  console.log('Platform Status Counts:');
  console.table(counts);

  // Print some recent facebook/instagram/tiktok if any
  const { data: nonYt, error2 } = await supabase
    .from('comments_queue')
    .select('*')
    .neq('platform', 'youtube')
    .limit(10);

  if (error2) {
    console.error('Error fetching non-youtube data:', error2.message);
  } else {
    console.log('\nRecent Non-YouTube Comments:');
    console.table(nonYt.map(c => ({
      id: c.id,
      author: c.author_name,
      text: c.original_text,
      status: c.status,
      platform: c.platform
    })));
  }
}

checkPlatforms();
