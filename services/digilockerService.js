"use strict";

const axios = require("axios");
const crypto = require("crypto");
const querystring = require("querystring");

/**
 * ═══════════════════════════════════════════════════════════════
 * DigiLocker Service (Meri Pehchaan Sandbox)
 * ═══════════════════════════════════════════════════════════════
 * 
 * API Endpoints:
 *   Auth:  https://dev-meripehchaan.dl6.in/public/oauth2/1/authorize
 *   Token: https://dev-meripehchaan.dl6.in/public/oauth2/1/token
 *   User:  https://dev-meripehchaan.dl6.in/public/oauth2/1/user
 * 
 * ═══════════════════════════════════════════════════════════════
 */

// Store code verifiers (use Redis in production)
const codeVerifierStore = new Map();

class DigiLockerService {
  constructor() {
    this.clientId = process.env.DIGILOCKER_CLIENT_ID;
    this.clientSecret = process.env.DIGILOCKER_CLIENT_SECRET;
    this.authUrl = process.env.DIGILOCKER_AUTH_URL;
    this.tokenUrl = process.env.DIGILOCKER_TOKEN_URL;
    this.userUrl = process.env.DIGILOCKER_USER_URL;
    this.redirectUri = process.env.DIGILOCKER_REDIRECT_URI;
  }

  // ─────────────────────────────────────────────────────────────────
  // PKCE Helpers
  // ─────────────────────────────────────────────────────────────────

  /**
   * Generate code verifier (43-128 characters, URL safe)
   */
  generateCodeVerifier() {
    return crypto.randomBytes(32).toString("base64url");
  }

  /**
   * Generate code challenge (SHA256 hash, Base64URL encoded)
   */
  generateCodeChallenge(codeVerifier) {
    const hash = crypto.createHash("sha256").update(codeVerifier).digest();
    return hash.toString("base64url");
  }

  /**
   * Store code verifier for a state
   */
  storeCodeVerifier(state, codeVerifier) {
    codeVerifierStore.set(state, {
      codeVerifier: codeVerifier,
      createdAt: Date.now(),
    });

    // Clean old entries (>10 minutes)
    const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
    for (const [key, value] of codeVerifierStore.entries()) {
      if (value.createdAt < tenMinutesAgo) {
        codeVerifierStore.delete(key);
      }
    }
  }

  /**
   * Get and remove code verifier for a state
   */
  getCodeVerifier(state) {
    const data = codeVerifierStore.get(state);
    if (data) {
      codeVerifierStore.delete(state);
      return data.codeVerifier;
    }
    return null;
  }

  // ─────────────────────────────────────────────────────────────────
  // OAuth Methods
  // ─────────────────────────────────────────────────────────────────

  /**
   * Generate Authorization URL with PKCE
   */
  getAuthorizationUrl(state) {
    // Generate PKCE values
    const codeVerifier = this.generateCodeVerifier();
    const codeChallenge = this.generateCodeChallenge(codeVerifier);

    // Store verifier for later
    this.storeCodeVerifier(state, codeVerifier);

    console.log("  📝 Code Verifier generated:", codeVerifier.substring(0, 20) + "...");
    console.log("  📝 Code Challenge generated:", codeChallenge.substring(0, 20) + "...");

    // Build URL with EXACT parameter names from API docs
    const params = new URLSearchParams();
    params.append("client_id", this.clientId);
    params.append("response_type", "code");
    params.append("redirect_uri", this.redirectUri);
    params.append("state", state);
    params.append("code_challenge", codeChallenge);  // Capital C
    params.append("code_challenge_method", "S256");   // Capital C

    const url = `${this.authUrl}?${params.toString()}`;
    
    console.log("  🔗 Auth URL:", url.substring(0, 100) + "...");

    return url;
  }

  /**
   * Exchange code for access token
   */
  async exchangeCodeForToken(code, codeVerifier) {
    try {
      console.log("  🔄 Exchanging code for token...");
      console.log("     Token URL:", this.tokenUrl);
      console.log("     Code:", code.substring(0, 20) + "...");
      console.log("     Code Verifier:", codeVerifier.substring(0, 20) + "...");

      const response = await axios.post(
        this.tokenUrl,
        querystring.stringify({
          grant_type: "authorization_code",
          code: code,
          redirect_uri: this.redirectUri,
          code_verifier: codeVerifier,
          client_id: this.clientId,
          client_secret: this.clientSecret,
        }),
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
          },
        }
      );

      console.log("  ✅ Token response received!");
      console.log("     Access Token:", response.data.access_token?.substring(0, 20) + "...");
      console.log("     DigiLocker ID:", response.data.digilocker_id || "N/A");
      console.log("     Name:", response.data.name || "N/A");

      return {
        success: true,
        data: response.data,
      };

    } catch (error) {
      console.error("  ❌ Token exchange failed:");
      console.error("     Status:", error.response?.status);
      console.error("     Error:", JSON.stringify(error.response?.data || error.message));

      return {
        success: false,
        error: error.response?.data || { message: error.message },
      };
    }
  }

  /**
   * Get user profile from DigiLocker
   */
  async getUserProfile(accessToken) {
    try {
      console.log("  👤 Fetching user profile...");
      console.log("     User URL:", this.userUrl);

      const response = await axios.get(this.userUrl, {
        headers: {
          "Authorization": `Bearer ${accessToken}`,
          "Accept": "application/json",
        },
      });

      // API returns { details: { ... } }
      const userData = response.data.details || response.data;

      console.log("  ✅ User profile received!");
      console.log("     DigiLocker ID:", userData.digilockerid || "N/A");
      console.log("     Name:", userData.name || "N/A");
      console.log("     DOB:", userData.dob || "N/A");
      console.log("     Gender:", userData.gender || "N/A");

      return {
        success: true,
        data: userData,
      };

    } catch (error) {
      console.error("  ❌ Profile fetch failed:");
      console.error("     Status:", error.response?.status);
      console.error("     Error:", JSON.stringify(error.response?.data || error.message));

      return {
        success: false,
        error: error.response?.data || { message: error.message },
      };
    }
  }

  /**
   * Complete OAuth flow
   */
  async completeOAuthFlow(code, state) {
    console.log("");
    console.log("  ─".repeat(30));
    console.log("  🔄 OAUTH FLOW STARTED");
    console.log("  ─".repeat(30));

    // Step 1: Get code verifier
    const codeVerifier = this.getCodeVerifier(state);
    
    if (!codeVerifier) {
      console.error("  ❌ Code verifier not found for state");
      return {
        success: false,
        error: { message: "Session expired. Please try again." },
      };
    }
    console.log("  ✅ Code verifier found");

    // Step 2: Exchange code for token
    const tokenResult = await this.exchangeCodeForToken(code, codeVerifier);
    
    if (!tokenResult.success) {
      return tokenResult;
    }

    const tokenData = tokenResult.data;
    const accessToken = tokenData.access_token;

    // Token response already contains user info!
    // But we can also call user endpoint for more details

    // Build user object from token response
    let user = {
      digilockerid: tokenData.digilocker_id,
      name: tokenData.name,
      dob: tokenData.dob,
      gender: tokenData.gender,
      eaadhaar: tokenData.eaadhar,
      reference_key: tokenData.reference_key,
    };

    // Optionally get more user details
    if (accessToken) {
      const userResult = await this.getUserProfile(accessToken);
      if (userResult.success) {
        user = { ...user, ...userResult.data };
      }
    }

    console.log("");
    console.log("  ─".repeat(30));
    console.log("  ✅ OAUTH FLOW COMPLETE");
    console.log("  ─".repeat(30));

    return {
      success: true,
      data: {
        accessToken: accessToken,
        refreshToken: tokenData.refresh_token,
        expiresIn: tokenData.expires_in,
        user: user,
      },
    };
  }
}

module.exports = new DigiLockerService();