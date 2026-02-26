
const express = require("express");
const router = express.Router();
const strapiClient = require("../utils/strapiClient");

const MOCK_USERS = {
  "1234": {
    digilockerid: "DL-MOCK-1234567890",
    name: "Vinay Kumar",
    dob: "01-01-1995",
    gender: "M",
    eaadhaar: "Y",
    mobile: "9876543210",
  },
  "5678": {
    digilockerid: "DL-MOCK-9876543210",
    name: "Test User",
    dob: "15-06-2000",
    gender: "F",
    eaadhaar: "Y",
    mobile: "9123456789",
  },
};

router.get("/mock-login", (req, res) => {
  res.send(
    '<!DOCTYPE html><html><head><title>Mock DigiLocker</title>' +
    '<style>body{font-family:Arial;max-width:500px;margin:50px auto;padding:20px;background:#f5f5f5}' +
    '.card{background:#fff;padding:30px;border-radius:10px;box-shadow:0 2px 10px rgba(0,0,0,.1)}' +
    'h2{color:#1a237e;text-align:center}' +
    '.warn{background:#fff3e0;padding:10px;border-radius:5px;margin:15px 0;border-left:4px solid #ff9800;font-size:14px}' +
    '.uc{border:1px solid #ddd;padding:15px;margin:10px 0;border-radius:8px;cursor:pointer;transition:.2s}' +
    '.uc:hover{border-color:#1a237e;background:#e8eaf6}' +
    '.uc h4{margin:0 0 5px;color:#1a237e}.uc p{margin:0;color:#666;font-size:13px}' +
    'a{display:block;text-decoration:none;color:inherit}</style></head>' +
    '<body><div class="card"><h2>Mock DigiLocker Login</h2>' +
    '<div class="warn">DigiLocker sandbox is DOWN. This simulates the full flow.</div>' +
    '<a href="/auth/mock-callback?user=1234"><div class="uc"><h4>Vinay Kumar</h4>' +
    '<p>DOB: 01-01-1995 | Male</p><p>ID: DL-MOCK-1234567890</p></div></a>' +
    '<a href="/auth/mock-callback?user=5678"><div class="uc"><h4>Test User</h4>' +
    '<p>DOB: 15-06-2000 | Female</p><p>ID: DL-MOCK-9876543210</p></div></a>' +
    '</div></body></html>'
  );
});

router.get("/mock-callback", async (req, res) => {
  var mockUser = MOCK_USERS[req.query.user || "1234"];
  console.log("\n" + "=".repeat(70));
  console.log("MOCK DIGILOCKER CALLBACK");
  console.log("User:", mockUser.name);
  console.log("=".repeat(70));

  try {
    var strapiResult = await strapiClient.syncUser(mockUser);
    if (!strapiResult.success) {
      return res.send(
        "<h2>Strapi Sync Failed</h2><pre>" +
        JSON.stringify(strapiResult.error, null, 2) +
        "</pre><a href='/auth/mock-login'>Try Again</a>"
      );
    }
    var jwt = strapiResult.data.jwt;
    var su = strapiResult.data.user;
    var displayName = su.fullName || mockUser.name;

    console.log("JWT:", jwt.substring(0, 30) + "...");
    console.log("User ID:", su.id);
    console.log("MOCK LOGIN COMPLETE!\n" + "=".repeat(70));

    var flutterUrl = process.env.FLUTTER_SUCCESS_URL +
      "?jwt=" + jwt +
      "&userId=" + su.id +
      "&email=" + su.email +
      "&name=" + encodeURIComponent(displayName);

    res.send(
      '<!DOCTYPE html><html><head><title>Success</title>' +
      '<style>body{font-family:Arial;max-width:600px;margin:50px auto;padding:20px;background:#f5f5f5}' +
      '.card{background:#fff;padding:30px;border-radius:10px;box-shadow:0 2px 10px rgba(0,0,0,.1)}' +
      'h2{color:#2e7d32;text-align:center}' +
      '.ok{background:#e8f5e9;padding:15px;border-radius:5px;border-left:4px solid #4caf50}' +
      '.row{padding:8px 0;border-bottom:1px solid #eee;display:flex;justify-content:space-between}' +
      '.lb{font-weight:700;color:#555}' +
      '.vl{color:#1a237e;word-break:break-all;max-width:350px;text-align:right}' +
      '.jwt{background:#f5f5f5;padding:10px;border-radius:5px;margin-top:15px;word-break:break-all;font-family:monospace;font-size:11px;max-height:100px;overflow-y:auto}' +
      '.dl{background:#e3f2fd;padding:10px;border-radius:5px;margin-top:15px;word-break:break-all;font-size:12px}' +
      '.btn{display:inline-block;padding:10px 20px;background:#1a237e;color:#fff;text-decoration:none;border-radius:5px;margin-top:15px}' +
      '</style></head><body><div class="card"><h2>Mock Login Successful!</h2>' +
      '<div class="ok">Full flow completed. Strapi user created/updated.</div>' +
      '<h3>User Info</h3>' +
      '<div class="row"><span class="lb">Name</span><span class="vl">' + displayName + '</span></div>' +
      '<div class="row"><span class="lb">Email</span><span class="vl">' + su.email + '</span></div>' +
      '<div class="row"><span class="lb">User ID</span><span class="vl">' + su.id + '</span></div>' +
      '<div class="row"><span class="lb">DigiLocker ID</span><span class="vl">' + mockUser.digilockerid + '</span></div>' +
      '<h3>JWT Token</h3>' +
      '<div class="jwt">' + jwt + '</div>' +
      '<h3>Flutter Deep Link</h3>' +
      '<div class="dl">' + flutterUrl + '</div>' +
      '<a href="/auth/mock-login" class="btn">Try Another User</a>' +
      '</div></body></html>'
    );
  } catch (error) {
    console.log("Error:", error.message);
    res.send(
      "<h2>Error</h2><pre>" + error.message +
      "</pre><a href='/auth/mock-login'>Try Again</a>"
    );
  }
});

router.get("/mock-status", (req, res) => {
  res.json({ mock: "running", url: "http://localhost:8003/auth/mock-login" });
});

module.exports = router;
