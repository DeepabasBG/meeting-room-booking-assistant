import "dotenv/config";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { CohereClientV2 } from "cohere-ai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_PATH = path.join(__dirname, "../data/store.json");

const cohere = new CohereClientV2({ token: process.env.COHERE_API_KEY });

async function generateSeedData() {
  console.log("Generating realistic meeting room & booking data using Cohere...");

  const prompt = `Generate JSON test data for a corporate office meeting room booking system.
Requirements:
1. "rooms": an array of 5 meeting rooms. Must include:
   - "Everest": capacity 4, floor 3, equipment ["projector", "whiteboard", "video_call"]
   - "Nilgiri": capacity 6, floor 2, equipment ["tv_screen", "video_call", "whiteboard"]
   - Plus 3 other Indian mountain-themed rooms (e.g., Kanchenjunga, Sahyadri, Aravalli) with capacities between 2 and 12 and varied equipment from ["video_call", "projector", "tv_screen", "whiteboard", "conference_phone"].
2. "bookings": an array of 4 realistic existing bookings on "2027-01-11" (Monday):
   - Must include a booking in "Nilgiri" from "10:00" to "11:00" by employee "E104" titled "Sprint Planning" for 5 attendees (so 10:30-11:30 conflicts!).
   - Include 3 other valid non-overlapping bookings across other rooms/times between 09:00 and 18:00 in 30-minute increments.
   - Each booking object must have: id (e.g., "BK-1001"), roomName, employeeId, title, date ("YYYY-MM-DD"), startTime ("HH:MM"), endTime ("HH:MM"), attendees (number).

Return ONLY valid JSON matching: { "rooms": [...], "bookings": [...] }`;

  const response = await cohere.chat({
    model: process.env.COHERE_MODEL || "command-a-03-2025",
    messages: [{ role: "user", content: prompt }],
    responseFormat: { type: "json_object" },
    temperature: 0.2
  });

  const rawText = response.message.content[0].text;
  const parsed = JSON.parse(rawText);

  await fs.mkdir(path.dirname(STORE_PATH), { recursive: true });
  await fs.writeFile(STORE_PATH, JSON.stringify(parsed, null, 2), "utf-8");

  console.log(`Seeded ${parsed.rooms.length} rooms and ${parsed.bookings.length} bookings to ${STORE_PATH}`);
}

generateSeedData().catch((err) => {
  console.error("Failed to generate seed data:", err);
  process.exit(1);
});
