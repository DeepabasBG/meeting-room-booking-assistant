import { CohereClientV2 } from "cohere-ai";
import { RoomMcpClient } from "./mcp-client.js";

const MAX_STEPS = 8;

function getEffectiveToday() {
  return process.env.MOCK_TODAY || new Date().toISOString().slice(0, 10);
}

function buildSystemPrompt() {
  const todayStr = getEffectiveToday();
  return `You are a helpful corporate Meeting Room Booking Assistant.
Today's date is ${todayStr}.

STRICT OPERATIONAL RULES:
1. CHECK BEFORE BOOKING: Whenever an employee asks to book a room, ALWAYS call 'find_available_rooms' first for that date, time range, and attendee count before calling 'book_room'.
2. SUGGEST ALTERNATIVES: If the requested room is busy, too small, or lacks required equipment, check the results from 'find_available_rooms' (or call it if needed) and clearly recommend available rooms that fit their requirements instead of merely saying no.
3. ASK, DON'T GUESS: To book a room, you MUST have:
   - Employee ID (e.g., E101)
   - Date
   - Start time and End time (convert 12-hour times like "3-4 PM" to 24-hour "15:00" and "16:00")
   - Number of attendees
   If any of these are missing or ambiguous, ask the employee politely before attempting to book. (If meeting title is omitted, you may default to "Team Meeting").
4. NEVER INVENT IDs OR ROOMS: Only state room names, capacities, equipment, and Booking IDs (e.g., BK-1005) that came directly from tool outputs.
5. CONFIRM CLEARLY: When 'book_room' succeeds, clearly confirm the Room Name, Date, Time (start–end), Attendees, Title, and Booking ID.
6. EXPLAIN REJECTIONS: If a tool returns an error (isError: true), explain the reason in plain, helpful words and share the next step or alternative rooms.

Office Hours & Policies: Monday–Friday, 09:00–19:00, 30-minute steps, 30m–3h duration, up to 30 days ahead.`;
}

export class BookingAgent {
  constructor() {
    this.cohere = new CohereClientV2({ token: process.env.COHERE_API_KEY });
    this.model = process.env.COHERE_MODEL || "command-a-03-2025";
  }

  async run(conversationMessages) {
    const mcpClient = new RoomMcpClient();
    const trace = [];

    try {
      await mcpClient.connect();
      const tools = mcpClient.getCohereTools();

      const messages = [
        { role: "system", content: buildSystemPrompt() },
        ...conversationMessages
      ];

      for (let step = 1; step <= MAX_STEPS; step++) {
        const response = await this.cohere.chat({
          model: this.model,
          messages,
          tools,
          temperature: 0.1
        });

        const assistantMsg = response.message;
        messages.push(assistantMsg);

        if (!assistantMsg.toolCalls || assistantMsg.toolCalls.length === 0) {
          const finalText = (assistantMsg.content || [])
            .map((c) => c.text || "")
            .join("")
            .trim();

          return {
            reply: finalText,
            stepsUsed: step,
            trace
          };
        }

        for (const toolCall of assistantMsg.toolCalls) {
          const toolName = toolCall.function.name;
          let parsedArgs = {};
          try {
            parsedArgs =
              typeof toolCall.function.arguments === "string"
                ? JSON.parse(toolCall.function.arguments)
                : toolCall.function.arguments || {};
          } catch {
            parsedArgs = {};
          }

          const observation = await mcpClient.callTool(toolName, parsedArgs);

          trace.push({
            step,
            tool: toolName,
            args: parsedArgs,
            isError: observation.isError,
            result: observation.output
          });

          messages.push({
            role: "tool",
            toolCallId: toolCall.id,
            content: observation.output
          });
        }
      }

      return {
        reply: "I reached the maximum number of reasoning steps while processing your request. Please try narrowing down your request.",
        stepsUsed: MAX_STEPS,
        trace
      };
    } finally {
      await mcpClient.close();
    }
  }
}
