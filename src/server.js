import "dotenv/config";
import express from "express";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { BookingAgent } from "./agent.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_PATH = path.join(__dirname, "../data/store.json");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));

const agent = new BookingAgent();

app.get("/api/state", async (_req, res) => {
  try {
    const raw = await fs.readFile(STORE_PATH, "utf-8");
    const store = JSON.parse(raw);
    res.json({
      today: process.env.MOCK_TODAY || new Date().toISOString().slice(0, 10),
      ...store
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to load room store: " + err.message });
  }
});

app.post("/api/chat", async (req, res) => {
  try {
    const { messages } = req.body;
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "messages array is required" });
    }

    const result = await agent.run(messages);
    res.json(result);
  } catch (err) {
    console.error("Agent error:", err);
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Meeting Room Booking Assistant running at http://localhost:${PORT}`);
});
