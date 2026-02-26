const axios = require("axios");

class StrapiClient {
  constructor() {
    this.baseUrl = process.env.STRAPI_URL || "http://localhost:1337";
    this.adminToken = process.env.STRAPI_ADMIN_TOKEN;
  }

  /**
   * Sync DigiLocker user with Strapi
   */
  async syncUser(digilockerUser) {
    try {
      const digilockerId = digilockerUser.digilockerid || digilockerUser.eaadhaar || "unknown";
      const email = `${digilockerId}@digilocker.gov.in`;
      const name = digilockerUser.name || digilockerUser.given_name || "DigiLocker User";

      console.log("📤 Syncing user with Strapi...");
      console.log("   DigiLocker ID:", digilockerId);
      console.log("   Email:", email);
      console.log("   Name:", name);

      const response = await axios.post(
        `${this.baseUrl}/api/digilocker/sync-user`,
        {
          digilockerId: digilockerId,
          email: email,
          fullName: name,
          digilockerData: digilockerUser,
        },
        {
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.adminToken}`,
          },
        }
      );

      console.log("✅ Strapi sync successful!");
      return {
        success: true,
        data: response.data,
      };
    } catch (error) {
      console.error("❌ Strapi sync failed:");
      console.error("   Status:", error.response?.status);
      console.error("   Error:", error.response?.data || error.message);

      // If Strapi endpoint not ready, return mock data for testing
      if (error.response?.status === 404) {
        console.log("⚠️  Strapi endpoint not found. Returning mock data for testing.");
        return {
          success: true,
          data: {
            jwt: "mock_jwt_token_for_testing",
            user: {
              id: 1,
              email: `${digilockerUser.digilockerid}@digilocker.gov.in`,
              fullName: digilockerUser.name || "Test User",
              digilockerId: digilockerUser.digilockerid,
            },
          },
        };
      }

      return {
        success: false,
        error: error.response?.data || error.message,
      };
    }
  }
}

module.exports = new StrapiClient();