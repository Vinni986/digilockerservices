require("dotenv").config();
const express = require("express");
const cors = require("cors");
const authRoutes = require("./routes/authRoutes");

const app = express();
const PORT = process.env.PORT || 8003;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, res, next) => {
  console.log(`📨 ${new Date().toLocaleTimeString()} - ${req.method} ${req.path}`);
  next();
});

// Routes
app.use("/auth", authRoutes);
app.use("/auth", require("./routes/mockRoute"));

// DigiLocker callback at /doc.php (matches Partner Portal)
app.get("/doc.php", require("./controllers/authController").callback);

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    service: "DigiLocker Auth Service",
    port: PORT,
    timestamp: new Date().toISOString(),
  });
});

// Home route
app.get("/", (req, res) => {
  res.json({
    message: "DigiLocker Auth Service Running!",
    port: PORT,
    endpoints: {
      login: `GET http://localhost:${PORT}/auth/digilocker/login`,
      callback: `GET http://localhost:${PORT}/doc.php`,
      test: `GET http://localhost:${PORT}/auth/test`,
      health: `GET http://localhost:${PORT}/health`,
    },
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error("❌ Error:", err.message);
  res.status(500).json({ error: err.message });
});

// Start server
app.listen(PORT, () => {
  console.log("");
  console.log("═".repeat(60));
  console.log("🚀 DigiLocker Service Started!");
  console.log("═".repeat(60));
  console.log(`🌐 URL: http://localhost:${PORT}`);
  console.log("");
  console.log("📋 Endpoints:");
  console.log(`   Login:    http://localhost:${PORT}/auth/digilocker/login`);
  console.log(`   Callback: http://localhost:${PORT}/doc.php`);
  console.log(`   Test:     http://localhost:${PORT}/auth/test`);
  console.log("═".repeat(60));
  console.log("");
});