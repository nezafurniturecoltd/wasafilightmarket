import dotenv from "dotenv";

// Works with your existing .env.local as well as a plain .env file.
dotenv.config({ path: ".env.local" });
dotenv.config();

export const SITE_URL =
  process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
export const PORT = Number(process.env.PORT || 3000);
export const IS_PROD = process.env.NODE_ENV === "production";
