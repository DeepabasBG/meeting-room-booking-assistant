import "dotenv/config";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_PATH = path.join(__dirname, "../data/store.json");

function getTodayDate() {
  if (process.env.MOCK_TODAY) {
    return new Date(`${process.env.MOCK_TODAY}T00:00:00`);
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

async function readStore() {
  const raw = await fs.readFile(STORE_PATH, "utf-8");
  return JSON.parse(raw);
}

async function writeStore(data) {
  await fs.writeFile(STORE_PATH, JSON.stringify(data, null, 2), "utf-8");
}

function parseMinutes(timeStr) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeStr);
  if (!match) return null;
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

function isOverlapping(startA, endA, startB, endB) {
  return startA < endB && endA > startB;
}

function validateBookingRules({ room, date, startTime, endTime, attendees, existingBookings }) {
  const dateObj = new Date(`${date}T00:00:00`);
  if (Number.isNaN(dateObj.getTime()) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return "Invalid date format. Use YYYY-MM-DD (e.g., 2027-01-11).";
  }

  const dayOfWeek = dateObj.getDay();
  if (dayOfWeek === 0 || dayOfWeek === 6) {
    return `Bookings are only allowed Monday to Friday (${date} falls on a weekend). Choose a weekday.`;
  }

  const today = getTodayDate();
  const diffDays = Math.round((dateObj - today) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return `Bookings must be in the future. ${date} is in the past relative to ${today.toISOString().slice(0, 10)}.`;
  }
  if (diffDays > 30) {
    return `Bookings can be made at most 30 days in advance (today is ${today.toISOString().slice(0, 10)}). Choose an earlier date.`;
  }

  const startMin = parseMinutes(startTime);
  const endMin = parseMinutes(endTime);
  if (startMin === null || endMin === null) {
    return "Invalid time format. Use 24-hour HH:MM format (e.g., 10:00, 15:30).";
  }
  if (startMin % 30 !== 0 || endMin % 30 !== 0) {
    return "Times must be in 30-minute increments (e.g., 09:00, 09:30, 10:00).";
  }
  if (startMin < 9 * 60 || endMin > 19 * 60) {
    return "Bookings are allowed between 09:00 and 19:00 only.";
  }
  const duration = endMin - startMin;
  if (duration < 30) {
    return "A booking must last at least 30 minutes.";
  }
  if (duration > 180) {
    return "A booking can last at most 3 hours (180 minutes).";
  }

  if (!Number.isInteger(attendees) || attendees < 1) {
    return "Attendees must be at least 1 person.";
  }
  if (attendees > room.capacity) {
    return `${room.name} has a maximum capacity of ${room.capacity} people, which cannot fit ${attendees} attendees. Try find_available_rooms for a larger room.`;
  }

  const conflict = existingBookings.find(
    (b) =>
      b.roomName.toLowerCase() === room.name.toLowerCase() &&
      b.date === date &&
      isOverlapping(startMin, endMin, parseMinutes(b.startTime), parseMinutes(b.endTime))
  );

  if (conflict) {
    return `${room.name} is busy ${conflict.startTime}–${conflict.endTime} (${conflict.title}). Try find_available_rooms for another room or time slot.`;
  }

  return null;
}

function errorResponse(message) {
  return {
    isError: true,
    content: [{ type: "text", text: message }]
  };
}

function okResponse(payload) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }]
  };
}

const server = new McpServer({
  name: "meeting-room-server",
  version: "1.0.0"
});

server.tool(
  "list_rooms",
  "List all meeting rooms with their capacity, floor, and equipment. Optionally filter by minimum capacity or required equipment.",
  {
    minCapacity: z.number().int().min(1).optional().describe("Minimum required seating capacity"),
    equipment: z.string().optional().describe("Required equipment (e.g., video_call, projector, whiteboard, tv_screen)")
  },
  async ({ minCapacity, equipment }) => {
    const store = await readStore();
    let rooms = store.rooms;

    if (minCapacity !== undefined) {
      rooms = rooms.filter((r) => r.capacity >= minCapacity);
    }
    if (equipment) {
      const reqEq = equipment.toLowerCase().replace(/\s+/g, "_");
      rooms = rooms.filter((r) => r.equipment.some((e) => e.toLowerCase().includes(reqEq)));
    }

    return okResponse({ rooms, count: rooms.length });
  }
);

server.tool(
  "find_available_rooms",
  "Check room availability for a specific date, time range, and optional minimum capacity or equipment. Always call this before book_room.",
  {
    date: z.string().describe("Date in YYYY-MM-DD format"),
    startTime: z.string().describe("Start time in 24-hour HH:MM format (e.g., 10:00)"),
    endTime: z.string().describe("End time in 24-hour HH:MM format (e.g., 11:00)"),
    minCapacity: z.number().int().min(1).optional().describe("Minimum required capacity"),
    equipment: z.string().optional().describe("Optional required equipment")
  },
  async ({ date, startTime, endTime, minCapacity = 1, equipment }) => {
    const store = await readStore();

    const windowCheck = validateBookingRules({
      room: { name: "Check", capacity: 999 },
      date,
      startTime,
      endTime,
      attendees: 1,
      existingBookings: []
    });
    if (windowCheck) {
      return errorResponse(windowCheck);
    }

    const startMin = parseMinutes(startTime);
    const endMin = parseMinutes(endTime);

    const roomStatuses = store.rooms.map((room) => {
      const conflicts = store.bookings.filter(
        (b) =>
          b.roomName.toLowerCase() === room.name.toLowerCase() &&
          b.date === date &&
          isOverlapping(startMin, endMin, parseMinutes(b.startTime), parseMinutes(b.endTime))
      );

      const fitsCapacity = room.capacity >= minCapacity;
      const fitsEquipment =
        !equipment ||
        room.equipment.some((e) => e.toLowerCase().includes(equipment.toLowerCase().replace(/\s+/g, "_")));

      return {
        ...room,
        available: conflicts.length === 0,
        fitsRequirements: conflicts.length === 0 && fitsCapacity && fitsEquipment,
        conflicts: conflicts.map((c) => `${c.startTime}-${c.endTime}`)
      };
    });

    const matchingAvailableRooms = roomStatuses.filter((r) => r.fitsRequirements);

    return okResponse({
      date,
      startTime,
      endTime,
      minCapacity,
      matchingAvailableRooms,
      allRoomsStatus: roomStatuses
    });
  }
);

server.tool(
  "book_room",
  "Book a meeting room after verifying availability. Enforces all corporate booking rules.",
  {
    roomName: z.string().describe("Exact name of the meeting room (e.g., Everest, Nilgiri)"),
    employeeId: z.string().describe("Employee ID making the booking (e.g., E101)"),
    date: z.string().describe("Booking date in YYYY-MM-DD format"),
    startTime: z.string().describe("Start time in 24-hour HH:MM format"),
    endTime: z.string().describe("End time in 24-hour HH:MM format"),
    attendees: z.number().int().min(1).describe("Number of people attending"),
    title: z.string().default("Team Meeting").describe("Meeting subject or title")
  },
  async ({ roomName, employeeId, date, startTime, endTime, attendees, title }) => {
    const store = await readStore();
    const room = store.rooms.find((r) => r.name.toLowerCase() === roomName.trim().toLowerCase());

    if (!room) {
      const validNames = store.rooms.map((r) => r.name).join(", ");
      return errorResponse(`Room "${roomName}" does not exist. Available rooms are: ${validNames}.`);
    }

    const validationError = validateBookingRules({
      room,
      date,
      startTime,
      endTime,
      attendees,
      existingBookings: store.bookings
    });

    if (validationError) {
      return errorResponse(validationError);
    }

    const maxNum = store.bookings.reduce((max, b) => {
      const num = parseInt(b.id.replace(/\D/g, ""), 10);
      return Number.isNaN(num) ? max : Math.max(max, num);
    }, 1000);
    const bookingId = `BK-${maxNum + 1}`;

    const newBooking = {
      id: bookingId,
      roomName: room.name,
      employeeId: employeeId.trim().toUpperCase(),
      title: title.trim() || "Team Meeting",
      date,
      startTime,
      endTime,
      attendees
    };

    store.bookings.push(newBooking);
    await writeStore(store);

    return okResponse({
      status: "CONFIRMED",
      booking: newBooking
    });
  }
);

server.tool(
  "cancel_booking",
  "Cancel an existing booking by booking ID. Only the employee who created the booking can cancel it.",
  {
    bookingId: z.string().describe("The booking ID (e.g., BK-1001)"),
    employeeId: z.string().describe("Employee ID requesting the cancellation")
  },
  async ({ bookingId, employeeId }) => {
    const store = await readStore();
    const index = store.bookings.findIndex(
      (b) => b.id.toLowerCase() === bookingId.trim().toLowerCase()
    );

    if (index === -1) {
      return errorResponse(`Booking "${bookingId}" was not found. Check the booking ID and try again.`);
    }

    const booking = store.bookings[index];
    if (booking.employeeId.toUpperCase() !== employeeId.trim().toUpperCase()) {
      return errorResponse(
        `Permission denied: Booking ${booking.id} belongs to ${booking.employeeId}. Only the employee who made a booking can cancel it.`
      );
    }

    store.bookings.splice(index, 1);
    await writeStore(store);

    return okResponse({
      status: "CANCELLED",
      cancelledBooking: booking
    });
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
