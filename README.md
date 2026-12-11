# Meeting Room Booking Assistant (Node.js + Express + MCP + Cohere)

An AI-powered corporate meeting room booking assistant that allows employees to check room availability, book rooms, and cancel reservations in plain English without double-booking.

## Architecture Diagram

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                              Browser (Frontend UI)                           │
│   • Clean Chat Interface + Quick Test Prompts + Live Room/Booking Sidebar    │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │ HTTP POST /api/chat & GET /api/state
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                        Express Server (src/server.js)                        │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                      Cohere ReAct Agent (src/agent.js)                       │
│   • Loop: Think → Act → Observe (MAX_STEPS = 8)                              │
│   • Converts MCP JSON Schemas ──► Cohere v2 Tool Definitions                 │
│   • Enforces: Check before booking, Ask missing info, Suggest alternatives   │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                       MCP Client (src/mcp-client.js)                         │
│   • Spawns MCP Server child process via StdioClientTransport                 │
│   • Discovers tools dynamically (listTools) & routes calls (callTool)        │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │ JSON-RPC 2.0 over stdio (stdin/stdout)
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                       MCP Server (src/mcp-server.js)                         │
│   • Single Source of Truth (data/store.json)                                 │
│   • Tools: list_rooms, find_available_rooms, book_room, cancel_booking       │
│   • Strict Validation: Mon–Fri 09:00–19:00, 30m steps, max 3h, <=30d ahead,  │
│     capacity, overlap check (back-to-back allowed), owner-only cancellation  │
└──────────────────────────────────────────────────────────────────────────────┘
```

## How It Works

1. **MCP Server (`src/mcp-server.js`)**: Runs as a standalone process communicating over `stdio`. It is the sole owner of `data/store.json` and enforces all booking policies (Mon–Fri 09:00–19:00, 30-min steps, 30m–3h duration, <=30 days advance window, capacity limits, no overlapping bookings, and owner-only cancellations).
2. **MCP Client (`src/mcp-client.js`)**: Spawns the MCP server via `StdioClientTransport`, dynamically lists available tools, translates MCP JSON Schemas into Cohere v2 tool definitions, executes calls, and closes cleanly.
3. **Cohere ReAct Agent (`src/agent.js`)**: Implements a `Think → Act → Observe` loop (`MAX_STEPS = 8`). It always checks availability before booking, asks for missing fields rather than guessing, and suggests alternative rooms when a requested room is busy or too small.
4. **Web UI (`public/`)**: Provides a split-screen interface with live room/booking visibility, one-click test prompts, and expandable MCP tool call traces.

## Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
# Add your COHERE_API_KEY in .env
```
*(Note: `MOCK_TODAY=2026-12-20` is set in `.env.example` so that `11 Jan 2027` falls within the 30-day advance booking rule during testing.)*

### 3. Generate Test Data with Cohere
```bash
npm run seed
```
This calls Cohere to populate `data/store.json` with 5 rooms (including **Everest** [cap 4] and **Nilgiri** [cap 6]) and initial bookings (including a 10:00–11:00 booking in Nilgiri).

### 4. Start the Web Application
```bash
npm start
```
Open `http://localhost:3000` in your browser and click any of the **Test Prompts** at the top of the chat window, or run the CLI test suite:
```bash
npm run test:prompts
```

## Expected Behavior on Test Cases

| Prompt | Agent Tool Flow | Outcome |
| :--- | :--- | :--- |
| *"Which rooms can hold 6 people with video call?"* | `list_rooms({ minCapacity: 6, equipment: "video_call" })` | Lists Nilgiri and larger video-enabled rooms from the store. |
| *"I'm E101. Book Everest on 11 Jan 2027, 10:00–11:00, design review, 3 people."* | `find_available_rooms` → `book_room` | Confirms booking with generated ID (e.g., `BK-1005`), room, date, and time. |
| *"I'm E103. Book Nilgiri on 11 Jan 2027, 10:30–11:30, for 6 people."* | `find_available_rooms` | Sees Nilgiri is busy `10:00–11:00`; explains conflict and suggests available rooms holding >= 6 people. |
| *"I'm E102. Book Everest on 11 Jan 2027, 3–4 PM, for 8 people."* | `find_available_rooms` | Sees Everest capacity is 4 (< 8); explains capacity limit and suggests free rooms holding >= 8 people. |
