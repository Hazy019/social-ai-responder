require('dotenv').config();

const ACCESS_TOKEN = process.env.META_PAGE_ACCESS_TOKEN;
const BASE_URL = "https://graph.facebook.com/v20.0";

async function checkToken() {
  console.log("Checking token info via /me endpoint...");
  const res = await fetch(`${BASE_URL}/me?access_token=${ACCESS_TOKEN}&fields=id,name`);
  const data = await res.json();
  console.log("Token Account:", data);
  
  console.log("\nChecking token permissions /me/permissions...");
  const res2 = await fetch(`${BASE_URL}/me/permissions?access_token=${ACCESS_TOKEN}`);
  const data2 = await res2.json();
  console.log("Permissions:");
  if (data2.data) {
    console.table(data2.data);
  } else {
    console.log(data2);
  }
}

checkToken();
