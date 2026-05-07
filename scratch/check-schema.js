require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

async function check() {
  const { data, error } = await supabase.from('comments_queue').select('reply_text').limit(1);
  if (error) console.error("Error:", error);
  else console.log("Success:", data);
}

check();
