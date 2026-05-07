require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

async function reset() {
  const { data, error } = await supabase.from('comments_queue')
    .update({ status: 'pending' })
    .eq('status', 'processing')
    .select('*');
  if (error) console.error(error);
  else console.log(`Reset ${data.length} comments to pending.`);
}

reset();
