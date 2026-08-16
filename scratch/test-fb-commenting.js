require('dotenv').config();

const ACCESS_TOKEN = (process.env.META_PAGE_ACCESS_TOKEN || '').replace(/^["']|["']$/g, '');
const PAGE_ID = (process.env.META_PAGE_ID || '').replace(/^["']|["']$/g, '');
const BASE_URL = "https://graph.facebook.com/v20.0";

async function testFacebookCommentFlow() {
  console.log("=== TESTING FACEBOOK COMMENTING PIPELINE ===");

  // 1. Get recent post or reel
  const pubRes = await fetch(`${BASE_URL}/${PAGE_ID}/published_posts?fields=id,message,created_time&limit=2&access_token=${ACCESS_TOKEN}`);
  const pubData = await pubRes.json();

  if (!pubData.data || pubData.data.length === 0) {
    console.log("❌ No published posts found to test.");
    return;
  }

  const targetPost = pubData.data[0];
  console.log(`Target Post: ID=${targetPost.id}, Message="${(targetPost.message || '').substring(0, 50)}..."`);

  // 2. Check if we can fetch comments on this post
  const commentsRes = await fetch(`${BASE_URL}/${targetPost.id}/comments?fields=id,message,from,created_time,can_comment,comments{id,message,from}&access_token=${ACCESS_TOKEN}`);
  const commentsData = await commentsRes.json();
  console.log("Existing Comments:", JSON.stringify(commentsData, null, 2));

  // 3. Test posting a top-level test comment on the post as the Page
  console.log(`\nTesting posting a test comment to post ${targetPost.id}...`);
  const postCommentRes = await fetch(`${BASE_URL}/${targetPost.id}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `[System Test] Automated architecture verification test (${new Date().toLocaleTimeString()})`,
      access_token: ACCESS_TOKEN
    })
  });

  const postCommentData = await postCommentRes.json();
  console.log("Post Comment Result:", JSON.stringify(postCommentData, null, 2));

  if (postCommentData.id) {
    const testCommentId = postCommentData.id;
    console.log(`✅ Successfully created test comment: ${testCommentId}`);

    // 4. Test replying to this comment (Nested Reply)
    console.log(`\nTesting nested reply to comment ${testCommentId}...`);
    const replyRes = await fetch(`${BASE_URL}/${testCommentId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `[System Test] Reply verification test to comment ${testCommentId}`,
        access_token: ACCESS_TOKEN
      })
    });
    const replyData = await replyRes.json();
    console.log("Nested Reply Result:", JSON.stringify(replyData, null, 2));

    // 5. Clean up / Delete the test comments so page is clean
    if (replyData.id) {
      console.log(`\nCleaning up test reply ${replyData.id}...`);
      const delReply = await fetch(`${BASE_URL}/${replyData.id}?access_token=${ACCESS_TOKEN}`, { method: 'DELETE' });
      console.log("Deleted Reply:", await delReply.json());
    }

    console.log(`Cleaning up test comment ${testCommentId}...`);
    const delComment = await fetch(`${BASE_URL}/${testCommentId}?access_token=${ACCESS_TOKEN}`, { method: 'DELETE' });
    console.log("Deleted Comment:", await delComment.json());
    console.log("\n🎉 Clean up finished! Facebook comment read/write/reply/delete verified!");
  } else {
    console.error("❌ Failed to post test comment:", postCommentData);
  }
}

testFacebookCommentFlow();
