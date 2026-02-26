"use strict";

const express = require("express");
const router = express.Router();
const authController = require("../controllers/authController");

// OAuth Routes
router.get("/digilocker/login", authController.login);
router.get("/digilocker/callback", authController.callback);

// Health & Status Routes
router.get("/test", authController.test);
router.get("/status", authController.status);

// Debug Route
router.get("/debug-url", async (req, res) => {
  const crypto = require("crypto");
  const digilockerService = require("../services/digilockerService");
  
  const state = crypto.randomBytes(16).toString("hex");
  const authUrl = digilockerService.getAuthorizationUrl(state);
  
  res.json({
    generatedUrl: authUrl,
  });
});

module.exports = router;