"use strict";

const crypto = require("crypto");
const digilockerService = require("../services/digilockerService");
const strapiClient = require("../utils/strapiClient");

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * DigiLocker Authentication Controller
 * ═══════════════════════════════════════════════════════════════════════════
 * 
 * Handles OAuth 2.0 + PKCE flow with DigiLocker (Meri Pehchaan)
 * 
 * Endpoints:
 *   GET /auth/digilocker/login    → Initiates OAuth flow
 *   GET /auth/digilocker/callback → Handles OAuth callback
 *   GET /auth/test                → Health check
 *   GET /auth/status              → Detailed status
 * 
 * Flow:
 *   1. User visits /login
 *   2. Redirect to DigiLocker with PKCE challenge
 *   3. User authenticates on DigiLocker
 *   4. DigiLocker redirects to /callback with code
 *   5. Exchange code for token (with PKCE verifier)
 *   6. Fetch user profile
 *   7. Sync with Strapi, get JWT
 *   8. Redirect to Flutter app with JWT
 * 
 * ═══════════════════════════════════════════════════════════════════════════
 */

// ─────────────────────────────────────────────────────────────────────────────
// Configuration
// ─────────────────────────────────────────────────────────────────────────────

const CONFIG = {
  STATE_EXPIRY_MINUTES: 10,
  STATE_LENGTH_BYTES: 32,
};

// ─────────────────────────────────────────────────────────────────────────────
// State Management (Use Redis in Production)
// ─────────────────────────────────────────────────────────────────────────────

const stateStore = new Map();

/**
 * Generate cryptographically secure state token
 * @returns {string} Hex encoded random state
 */
const generateState = () => {
  return crypto.randomBytes(CONFIG.STATE_LENGTH_BYTES).toString("hex");
};

/**
 * Store state with metadata
 * @param {string} state - State token
 * @param {object} metadata - Additional data to store
 */
const storeState = (state, metadata = {}) => {
  stateStore.set(state, {
    createdAt: Date.now(),
    ...metadata,
  });
};

/**
 * Validate and consume state token
 * @param {string} state - State token to validate
 * @returns {object|null} State data if valid, null if invalid
 */
const validateState = (state) => {
  if (!state || !stateStore.has(state)) {
    return null;
  }
  
  const stateData = stateStore.get(state);
  stateStore.delete(state); // One-time use
  
  // Check expiry
  const expiryTime = CONFIG.STATE_EXPIRY_MINUTES * 60 * 1000;
  if (Date.now() - stateData.createdAt > expiryTime) {
    return null;
  }
  
  return stateData;
};

/**
 * Clean expired states from memory
 */
const cleanExpiredStates = () => {
  const expiryTime = Date.now() - CONFIG.STATE_EXPIRY_MINUTES * 60 * 1000;
  let cleaned = 0;
  
  for (const [key, value] of stateStore.entries()) {
    if (value.createdAt < expiryTime) {
      stateStore.delete(key);
      cleaned++;
    }
  }
  
  return cleaned;
};

// ─────────────────────────────────────────────────────────────────────────────
// Logger Utility
// ─────────────────────────────────────────────────────────────────────────────

const Logger = {
  colors: {
    reset: "\x1b[0m",
    bright: "\x1b[1m",
    green: "\x1b[32m",
    red: "\x1b[31m",
    yellow: "\x1b[33m",
    blue: "\x1b[34m",
    cyan: "\x1b[36m",
  },

  divider: (char = "═", length = 70) => {
    console.log(char.repeat(length));
  },

  header: (title, icon = "📋") => {
    console.log("");
    Logger.divider();
    console.log(`${icon}  ${title}`);
    Logger.divider();
  },

  subHeader: (title) => {
    console.log("");
    Logger.divider("─", 50);
    console.log(`   ${title}`);
    Logger.divider("─", 50);
  },

  success: (message) => {
    console.log(`   ✅ ${message}`);
  },

  error: (message) => {
    console.log(`   ❌ ${message}`);
  },

  warning: (message) => {
    console.log(`   ⚠️  ${message}`);
  },

  info: (message) => {
    console.log(`   ℹ️  ${message}`);
  },

  step: (number, message) => {
    console.log(`   [Step ${number}] ${message}`);
  },

  data: (label, value, indent = 6) => {
    const spaces = " ".repeat(indent);
    console.log(`${spaces}${label}: ${value}`);
  },

  footer: (success = true) => {
    Logger.divider();
    console.log("");
  },

  timestamp: () => {
    return new Date().toISOString();
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Error Handler
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build error redirect URL
 * @param {string} errorCode - Error code
 * @param {string} message - Error message
 * @returns {string} Error redirect URL
 */
const buildErrorUrl = (errorCode, message) => {
  const errorUrl = new URL(process.env.FLUTTER_ERROR_URL);
  errorUrl.searchParams.append("error", errorCode);
  errorUrl.searchParams.append("message", message);
  errorUrl.searchParams.append("timestamp", Date.now().toString());
  return errorUrl.toString();
};

// ─────────────────────────────────────────────────────────────────────────────
// Controller Methods
// ─────────────────────────────────────────────────────────────────────────────

const authController = {
  /**
   * ═══════════════════════════════════════════════════════════════════════════
   * LOGIN
   * ═══════════════════════════════════════════════════════════════════════════
   * Initiates DigiLocker OAuth 2.0 + PKCE flow
   * 
   * GET /auth/digilocker/login
   * 
   * Query Parameters (optional):
   *   - dl_flow: "signin" | "signup" (default: signin)
   *   - verified_mobile: Pre-verified mobile number
   * 
   * Response: Redirects to DigiLocker authorization page
   */
  login: async (req, res) => {
    const requestId = crypto.randomBytes(4).toString("hex");
    
    try {
      Logger.header("DIGILOCKER LOGIN INITIATED", "🔐");
      Logger.data("Request ID", requestId);
      Logger.data("Timestamp", Logger.timestamp());
      Logger.data("Client IP", req.ip || req.connection.remoteAddress);

      // Step 1: Generate secure state
      Logger.subHeader("Step 1: Generate Security Tokens");
      const state = generateState();
      Logger.success("State token generated");
      Logger.data("State Length", `${state.length} characters`);

      // Step 2: Store state with metadata
      Logger.subHeader("Step 2: Store Session State");
      storeState(state, {
        requestId: requestId,
        ip: req.ip,
        userAgent: req.get("User-Agent"),
        dlFlow: req.query.dl_flow || "signin",
      });
      Logger.success("State stored in memory");
      Logger.data("Active States", stateStore.size);

      // Step 3: Clean expired states
      const cleaned = cleanExpiredStates();
      if (cleaned > 0) {
        Logger.info(`Cleaned ${cleaned} expired state(s)`);
      }

      // Step 4: Generate authorization URL
      Logger.subHeader("Step 3: Generate Authorization URL");
      const authUrl = digilockerService.getAuthorizationUrl(state);
      Logger.success("Authorization URL generated with PKCE");

      // Step 5: Redirect
      Logger.subHeader("Step 4: Redirect to DigiLocker");
      Logger.info("Redirecting user to DigiLocker...");
      Logger.data("URL Preview", authUrl.substring(0, 60) + "...");
      Logger.footer();

      return res.redirect(authUrl);

    } catch (error) {
      Logger.header("LOGIN ERROR", "❌");
      Logger.error(error.message);
      Logger.data("Request ID", requestId);
      Logger.data("Stack", error.stack?.split("\n")[1]?.trim() || "N/A");
      Logger.footer(false);

      return res.redirect(buildErrorUrl("login_failed", error.message));
    }
  },

  /**
   * ═══════════════════════════════════════════════════════════════════════════
   * CALLBACK
   * ═══════════════════════════════════════════════════════════════════════════
   * Handles OAuth callback from DigiLocker
   * 
   * GET /auth/digilocker/callback
   * 
   * Query Parameters:
   *   - code: Authorization code from DigiLocker
   *   - state: State token for CSRF validation
   *   - error: Error code (if authorization failed)
   * 
   * Response: Redirects to Flutter app with JWT or error
   */
  callback: async (req, res) => {
    const { code, state, error: dlError, error_description } = req.query;
    const requestId = crypto.randomBytes(4).toString("hex");

    Logger.header("DIGILOCKER CALLBACK RECEIVED", "📥");
    Logger.data("Request ID", requestId);
    Logger.data("Timestamp", Logger.timestamp());

    // Log received parameters
    Logger.subHeader("Received Parameters");
    Logger.data("Code", code ? `✓ Present (${code.length} chars)` : "✗ Missing");
    Logger.data("State", state ? `✓ Present (${state.length} chars)` : "✗ Missing");
    Logger.data("Error", dlError || "None");
    if (error_description) {
      Logger.data("Error Desc", error_description);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Validation Phase
    // ─────────────────────────────────────────────────────────────────────────

    Logger.subHeader("Validation Phase");

    // Check 1: DigiLocker errors
    if (dlError) {
      Logger.error(`DigiLocker returned error: ${dlError}`);
      Logger.data("Description", error_description || "No description");
      Logger.footer(false);
      
      return res.redirect(buildErrorUrl(
        "digilocker_error",
        error_description || dlError
      ));
    }
    Logger.success("No DigiLocker errors");

    // Check 2: State validation
    const stateData = validateState(state);
    if (!stateData) {
      Logger.error("Invalid or expired state token");
      Logger.warning("Possible causes:");
      Logger.data("", "- Session expired (>10 minutes)");
      Logger.data("", "- CSRF attack attempt");
      Logger.data("", "- Duplicate callback request");
      Logger.footer(false);
      
      return res.redirect(buildErrorUrl(
        "invalid_state",
        "Session expired. Please try again."
      ));
    }
    Logger.success("State validated successfully");
    Logger.data("Original Request ID", stateData.requestId || "N/A");

    // Check 3: Authorization code
    if (!code) {
      Logger.error("No authorization code received");
      Logger.footer(false);
      
      return res.redirect(buildErrorUrl(
        "missing_code",
        "Authorization code not received from DigiLocker"
      ));
    }
    Logger.success("Authorization code present");

    // ─────────────────────────────────────────────────────────────────────────
    // OAuth Flow Phase
    // ─────────────────────────────────────────────────────────────────────────

    try {
      Logger.subHeader("OAuth Token Exchange");
      
      // Step 1: Exchange code for token + get user profile
      Logger.step(1, "Exchanging code for access token (with PKCE)...");
      
      const oauthResult = await digilockerService.completeOAuthFlow(code, state);

      if (!oauthResult.success) {
        const errorMsg = oauthResult.error?.message || JSON.stringify(oauthResult.error);
        throw new Error(`OAuth flow failed: ${errorMsg}`);
      }

      Logger.success("Access token received");
      Logger.success("User profile fetched");

      const { user: digilockerUser, accessToken } = oauthResult.data;

      // Log user info (partially masked)
      Logger.subHeader("DigiLocker User Profile");
      Logger.data("DigiLocker ID", digilockerUser.digilockerid || "N/A");
      Logger.data("Name", digilockerUser.name || "N/A");
      Logger.data("DOB", digilockerUser.dob ? "✓ Received" : "N/A");
      Logger.data("Gender", digilockerUser.gender || "N/A");
      Logger.data("eAadhaar", digilockerUser.eaadhaar ? "✓ Linked" : "Not linked");

      // Step 2: Sync with Strapi
      Logger.subHeader("Strapi User Sync");
      Logger.step(2, "Syncing user with Strapi...");

      const strapiResult = await strapiClient.syncUser(digilockerUser);

      if (!strapiResult.success) {
        const errorMsg = strapiResult.error?.message || JSON.stringify(strapiResult.error);
        throw new Error(`Strapi sync failed: ${errorMsg}`);
      }

      Logger.success("User synced with Strapi");
      Logger.success("JWT token generated");

      const { jwt, user: strapiUser } = strapiResult.data;

      // Log Strapi user
      Logger.data("User ID", strapiUser.id);
      Logger.data("Email", strapiUser.email);
      Logger.data("Provider", strapiUser.provider || "digilocker");

      // Step 3: Build success redirect
      Logger.subHeader("Redirect Preparation");
      Logger.step(3, "Building success redirect URL...");

      const successUrl = new URL(process.env.FLUTTER_SUCCESS_URL);
      successUrl.searchParams.append("jwt", jwt);
      successUrl.searchParams.append("userId", strapiUser.id.toString());
      successUrl.searchParams.append("email", strapiUser.email);
      
      if (strapiUser.fullName || digilockerUser.name) {
        successUrl.searchParams.append(
          "name",
          encodeURIComponent(strapiUser.fullName || digilockerUser.name)
        );
      }

      // ─────────────────────────────────────────────────────────────────────────
      // Success Response
      // ─────────────────────────────────────────────────────────────────────────

      Logger.header("LOGIN SUCCESSFUL", "✅");
      Logger.data("User", strapiUser.fullName || digilockerUser.name || strapiUser.email);
      Logger.data("User ID", strapiUser.id);
      Logger.data("JWT", `${jwt.substring(0, 20)}...`);
      Logger.info("Redirecting to Flutter application...");
      Logger.footer();

      return res.redirect(successUrl.toString());

    } catch (error) {
      // ─────────────────────────────────────────────────────────────────────────
      // Error Response
      // ─────────────────────────────────────────────────────────────────────────

      Logger.header("CALLBACK ERROR", "❌");
      Logger.error(error.message);
      Logger.data("Request ID", requestId);
      
      if (error.stack) {
        Logger.subHeader("Stack Trace");
        const stackLines = error.stack.split("\n").slice(1, 4);
        stackLines.forEach(line => Logger.data("", line.trim()));
      }
      
      Logger.footer(false);

      return res.redirect(buildErrorUrl("callback_failed", error.message));
    }
  },

  /**
   * ═══════════════════════════════════════════════════════════════════════════
   * TEST
   * ═══════════════════════════════════════════════════════════════════════════
   * Health check and configuration validation
   * 
   * GET /auth/test
   * 
   * Response: JSON with service status and configuration
   */
  test: async (req, res) => {
    const checkEnv = (key) => {
      const value = process.env[key];
      if (!value) return "✗ Missing";
      if (value.includes("your_") || value.includes("_here")) return "⚠ Not configured";
      return "✓ Configured";
    };

    const config = {
      digilocker: {
        clientId: checkEnv("DIGILOCKER_CLIENT_ID"),
        clientSecret: checkEnv("DIGILOCKER_CLIENT_SECRET"),
        authUrl: checkEnv("DIGILOCKER_AUTH_URL"),
        tokenUrl: checkEnv("DIGILOCKER_TOKEN_URL"),
        userUrl: checkEnv("DIGILOCKER_USER_URL"),
        redirectUri: process.env.DIGILOCKER_REDIRECT_URI || "✗ Missing",
      },
      strapi: {
        url: checkEnv("STRAPI_URL"),
        adminToken: checkEnv("STRAPI_ADMIN_TOKEN"),
      },
      flutter: {
        successUrl: process.env.FLUTTER_SUCCESS_URL || "✗ Missing",
        errorUrl: process.env.FLUTTER_ERROR_URL || "✗ Missing",
      },
    };

    // Check overall readiness
    const isReady = 
      !config.digilocker.clientId.includes("✗") &&
      !config.digilocker.clientSecret.includes("✗") &&
      !config.strapi.url.includes("✗") &&
      !config.strapi.adminToken.includes("✗");

    const isFullyConfigured = 
      isReady &&
      !config.digilocker.clientId.includes("⚠") &&
      !config.digilocker.clientSecret.includes("⚠");

    return res.json({
      status: isFullyConfigured ? "ready" : isReady ? "partial" : "not_configured",
      message: isFullyConfigured 
        ? "Service is ready for DigiLocker authentication"
        : isReady 
          ? "Service is running but needs configuration"
          : "Service is not properly configured",
      service: {
        name: "DigiLocker Authentication Service",
        version: "1.0.0",
        environment: process.env.NODE_ENV || "development",
      },
      timestamp: new Date().toISOString(),
      stats: {
        activeStates: stateStore.size,
        uptime: `${Math.floor(process.uptime())}s`,
      },
      configuration: config,
      endpoints: {
        login: {
          method: "GET",
          path: "/auth/digilocker/login",
          description: "Initiate DigiLocker OAuth flow",
        },
        callback: {
          method: "GET",
          path: "/auth/digilocker/callback",
          description: "OAuth callback handler",
        },
        test: {
          method: "GET",
          path: "/auth/test",
          description: "This endpoint",
        },
        status: {
          method: "GET",
          path: "/auth/status",
          description: "Detailed service status",
        },
      },
    });
  },

  /**
   * ═══════════════════════════════════════════════════════════════════════════
   * STATUS
   * ═══════════════════════════════════════════════════════════════════════════
   * Detailed service status and metrics
   * 
   * GET /auth/status
   * 
   * Response: JSON with detailed service metrics
   */
  status: async (req, res) => {
    const uptime = process.uptime();
    const hours = Math.floor(uptime / 3600);
    const minutes = Math.floor((uptime % 3600) / 60);
    const seconds = Math.floor(uptime % 60);

    const memUsage = process.memoryUsage();

    return res.json({
      status: "running",
      service: "DigiLocker Authentication Service",
      version: "1.0.0",
      timestamp: new Date().toISOString(),
      uptime: {
        formatted: `${hours}h ${minutes}m ${seconds}s`,
        seconds: Math.floor(uptime),
      },
      memory: {
        heapUsed: `${Math.round(memUsage.heapUsed / 1024 / 1024)} MB`,
        heapTotal: `${Math.round(memUsage.heapTotal / 1024 / 1024)} MB`,
        rss: `${Math.round(memUsage.rss / 1024 / 1024)} MB`,
        external: `${Math.round(memUsage.external / 1024 / 1024)} MB`,
      },
      sessions: {
        activeStates: stateStore.size,
        stateExpiryMinutes: CONFIG.STATE_EXPIRY_MINUTES,
      },
      node: {
        version: process.version,
        platform: process.platform,
        arch: process.arch,
      },
      environment: process.env.NODE_ENV || "development",
    });
  },
};

module.exports = authController;