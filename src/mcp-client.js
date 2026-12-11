import path from "path";
import { fileURLToPath } from "url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_SCRIPT = path.join(__dirname, "mcp-server.js");

export class RoomMcpClient {
  constructor() {
    this.client = null;
    this.transport = null;
    this.mcpTools = [];
  }

  async connect() {
    if (this.client) return;

    this.transport = new StdioClientTransport({
      command: process.execPath,
      args: [SERVER_SCRIPT],
      env: { ...process.env }
    });

    this.client = new Client(
      { name: "cohere-room-booking-client", version: "1.0.0" },
      { capabilities: {} }
    );

    await this.client.connect(this.transport);
    const { tools } = await this.client.listTools();
    this.mcpTools = tools;
  }

  getCohereTools() {
    return this.mcpTools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description || "",
        parameters: {
          type: "object",
          properties: tool.inputSchema?.properties || {},
          required: tool.inputSchema?.required || []
        }
      }
    }));
  }

  async callTool(name, args = {}) {
    if (!this.client) {
      throw new Error("MCP Client is not connected.");
    }

    const result = await this.client.callTool({
      name,
      arguments: args
    });

    const textOutput = (result.content || [])
      .map((item) => (item.type === "text" ? item.text : JSON.stringify(item)))
      .join("\n");

    return {
      isError: Boolean(result.isError),
      output: textOutput
    };
  }

  async close() {
    if (this.transport) {
      await this.transport.close();
      this.transport = null;
      this.client = null;
    }
  }
}
