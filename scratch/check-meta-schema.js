require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

async function checkSchema() {
  console.log("🔍 Checking Supabase Schema...");

  // Check comments_queue
  const { data: cData, error: cError } = await supabase.from('comments_queue').select('platform').limit(1);
  if (cError) {
    console.error("❌ Column 'platform' missing in 'comments_queue'. Run the SQL migrations!");
  } else {
    console.log("✅ 'comments_queue' is ready.");
  }

  // Check videos
  const { data: vData, error: vError } = await supabase.from('videos').select('facebook_status, instagram_status').limit(1);
  if (vError) {
    console.error("❌ Columns 'facebook_status' or 'instagram_status' missing in 'videos'. Run the SQL migrations!");
  } else {
    console.log("✅ 'videos' table is ready.");
  }
}

checkSchema();
