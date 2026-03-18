#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { WebexCloudClient } from "./webex-client.js";
import { CloudDeviceConfig } from "./types.js";
import http from "http";
import { parse as parseUrl } from "url";

// Determine transport mode from command-line arguments
const args = process.argv.slice(2);
const mode = args.includes("--stdio")
  ? "stdio"
  : args.includes("--http")
  ? "http"
  : "auto";

// Auto-detect: use stdio if connected to a pipe, otherwise HTTP
const isStdio = mode === "stdio" || (mode === "auto" && !process.stdin.isTTY);
const isHttp = mode === "http" || (mode === "auto" && process.stdin.isTTY);

/**
 * MCP Server for Cisco RoomOS Devices via Webex Cloud API
 */
class RoomOSMCPServer {
  private server: Server;
  private clients: Map<string, WebexCloudClient> = new Map();

  constructor() {
    this.server = new Server(
      {
        name: "device-mcp-server",
        version: "1.0.0",
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.setupHandlers();
  }

  /**
   * Get or create Webex Cloud client for a device
   */
  private getClient(config: CloudDeviceConfig): WebexCloudClient {
    const key = `${config.deviceId}:${config.accessToken}`;

    if (!this.clients.has(key)) {
      this.clients.set(key, new WebexCloudClient(config));
    }

    return this.clients.get(key)!;
  }

  /**
   * Setup MCP handlers
   */
  private setupHandlers() {
    // List available tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      return {
        tools: this.getTools(),
      };
    });

    // Handle tool calls
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      if (!args) {
        throw new Error("Arguments required");
      }

      // Special handling for list_devices - only needs accessToken
      if (name === "list_devices") {
        if (!args.accessToken) {
          throw new Error("Access token required");
        }
        try {
          const result = await WebexCloudClient.listDevices(
            args.accessToken as string
          );
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(result, null, 2),
              },
            ],
          };
        } catch (error: any) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: false,
                    error: error.message,
                  },
                  null,
                  2
                ),
              },
            ],
            isError: true,
          };
        }
      }

      // Validate token authentication for all other tools
      if (!args.accessToken || !args.deviceId) {
        throw new Error(
          "Authentication required: accessToken and deviceId must be provided"
        );
      }

      // Create Webex Cloud client
      const cloudConfig: CloudDeviceConfig = {
        accessToken: args.accessToken as string,
        deviceId: args.deviceId as string,
      };
      const client = this.getClient(cloudConfig);

      try {
        const result = await this.handleToolCall(name, args, client);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (error: any) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  success: false,
                  error: error.message,
                },
                null,
                2
              ),
            },
          ],
          isError: true,
        };
      }
    });
  }

  /**
   * Handle individual tool calls
   */
  private async handleToolCall(
    toolName: string,
    args: any,
    client: WebexCloudClient
  ): Promise<any> {
    switch (toolName) {
      // ==================== DEVICE DISCOVERY ====================
      case "list_devices":
        // This is a static method that doesn't need a client instance
        return WebexCloudClient.listDevices(args.accessToken);

      // ==================== CALL CONTROL ====================
      case "dial":
        return client.dial(args.number, args.protocol || "SIP");

      case "answer_call":
        return client.answerCall(args.callId);

      case "disconnect_call":
        return client.disconnectCall(args.callId);

      case "hold_call":
        return client.holdCall(args.callId);

      case "resume_call":
        return client.resumeCall(args.callId);

      case "get_call_status":
        return client.getCallStatus();

      // ==================== AUDIO CONTROL ====================
      case "set_volume":
        return client.setVolume(args.level);

      case "mute_microphones":
        return client.muteMicrophones();

      case "unmute_microphones":
        return client.unmuteMicrophones();

      case "toggle_mute":
        return client.toggleMute();

      case "get_audio_status":
        return client.getAudioStatus();

      // ==================== VIDEO CONTROL ====================
      case "set_main_video_source":
        return client.setMainVideoSource(args.sourceId);

      case "enable_self_view":
        return client.enableSelfView();

      case "disable_self_view":
        return client.disableSelfView();

      case "get_video_status":
        return client.getVideoStatus();

      // ==================== CAMERA CONTROL ====================
      case "move_camera":
        return client.moveCamera(args.cameraId, {
          pan: args.pan,
          tilt: args.tilt,
          zoom: args.zoom,
        });

      case "activate_camera_preset":
        return client.activateCameraPreset(args.presetId);

      case "store_camera_preset":
        return client.storeCameraPreset(args.presetId);

      // ==================== STANDBY CONTROL ====================
      case "activate_standby":
        return client.activateStandby();

      case "deactivate_standby":
        return client.deactivateStandby();

      case "get_standby_status":
        return client.getStandbyStatus();

      // ==================== PRESENTATION CONTROL ====================
      case "start_presentation":
        return client.startPresentation(args.sourceId);

      case "stop_presentation":
        return client.stopPresentation();

      case "get_presentation_status":
        return client.getPresentationStatus();

      // ==================== BOOKINGS ====================
      case "get_bookings":
        return client.getBookings();

      case "get_booking_details":
        return client.getBookingDetails(args.bookingId);

      // ==================== SYSTEM ====================
      case "get_system_info":
        return client.getSystemInfo();

      case "restart_device":
        return client.restartDevice();

      case "get_network_info":
        return client.getNetworkInfo();

      // ==================== USER INTERFACE ====================
      case "send_ui_message":
        return client.sendUIMessage(args.text, args.duration);

      case "clear_ui_message":
        return client.clearUIMessage();

      // ==================== KIOSK MODE ====================
      case "open_web_kiosk":
        return client.openWebKiosk(args.url, args.title, args.mode);

      case "close_web_kiosk":
        return client.closeWebKiosk();

      // ==================== PROXIMITY ====================
      case "get_proximity_status":
        return client.getProximityStatus();

      // ==================== DIAGNOSTICS ====================
      case "run_network_diagnostics":
        return client.runNetworkDiagnostics(args.targetHost);

      case "get_diagnostic_results":
        return client.getDiagnosticResults();

      default:
        throw new Error(`Unknown tool: ${toolName}`);
    }
  }

  /**
   * Define available tools
   */
  private getTools(): Tool[] {
    return [
      // ==================== DEVICE DISCOVERY ====================
      {
        name: "list_devices",
        description:
          "List all Webex devices accessible with your access token. Use this first to discover available devices and get their deviceId for subsequent commands.",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
          },
          required: ["accessToken"],
        },
      },

      // ==================== CALL CONTROL ====================
      {
        name: "dial",
        description:
          "Dial a number or SIP URI to start a call via Webex Cloud API.",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            number: {
              type: "string",
              description: "Number or SIP URI to dial",
            },
            protocol: {
              type: "string",
              enum: ["SIP", "H323", "Spark"],
              description: "Call protocol (default: SIP)",
            },
          },
          required: ["accessToken", "deviceId", "number"],
        },
      },
      {
        name: "answer_call",
        description: "Answer an incoming call",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            callId: {
              type: "string",
              description: "Specific call ID (optional)",
            },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "disconnect_call",
        description: "Disconnect an active call",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            callId: {
              type: "string",
              description: "Specific call ID (optional)",
            },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "hold_call",
        description: "Put a call on hold",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            callId: {
              type: "string",
              description: "Specific call ID (optional)",
            },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "resume_call",
        description: "Resume a call that is on hold",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            callId: {
              type: "string",
              description: "Specific call ID (optional)",
            },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "get_call_status",
        description: "Get current call status",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },

      // ==================== AUDIO CONTROL ====================
      {
        name: "set_volume",
        description: "Set audio volume level (0-100)",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            level: {
              type: "number",
              minimum: 0,
              maximum: 100,
              description: "Volume level",
            },
          },
          required: ["accessToken", "deviceId", "level"],
        },
      },
      {
        name: "mute_microphones",
        description: "Mute all microphones",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "unmute_microphones",
        description: "Unmute all microphones",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "toggle_mute",
        description: "Toggle microphone mute status",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "get_audio_status",
        description: "Get current audio status",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },

      // ==================== VIDEO CONTROL ====================
      {
        name: "set_main_video_source",
        description: "Set the main video source",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            sourceId: { type: "number", description: "Video source ID" },
          },
          required: ["accessToken", "deviceId", "sourceId"],
        },
      },
      {
        name: "enable_self_view",
        description: "Enable self-view video",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "disable_self_view",
        description: "Disable self-view video",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "get_video_status",
        description: "Get current video status",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },

      // ==================== CAMERA CONTROL ====================
      {
        name: "move_camera",
        description: "Move camera position (pan, tilt, zoom)",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            cameraId: { type: "number", description: "Camera ID" },
            pan: {
              type: "number",
              description: "Pan position (-65535 to 65535)",
            },
            tilt: {
              type: "number",
              description: "Tilt position (-65535 to 65535)",
            },
            zoom: { type: "number", description: "Zoom level (0 to 65535)" },
          },
          required: ["accessToken", "deviceId", "cameraId"],
        },
      },
      {
        name: "activate_camera_preset",
        description: "Activate a saved camera preset",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            presetId: { type: "number", description: "Preset ID" },
          },
          required: ["accessToken", "deviceId", "presetId"],
        },
      },
      {
        name: "store_camera_preset",
        description: "Store current camera position as a preset",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            presetId: { type: "number", description: "Preset ID to store" },
          },
          required: ["accessToken", "deviceId", "presetId"],
        },
      },

      // ==================== STANDBY CONTROL ====================
      {
        name: "activate_standby",
        description: "Put device into standby mode",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "deactivate_standby",
        description: "Wake device from standby mode",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "get_standby_status",
        description: "Get device standby status",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },

      // ==================== PRESENTATION CONTROL ====================
      {
        name: "start_presentation",
        description: "Start sharing presentation",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            sourceId: {
              type: "number",
              description: "Presentation source ID (optional)",
            },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "stop_presentation",
        description: "Stop sharing presentation",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "get_presentation_status",
        description: "Get presentation status",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },

      // ==================== BOOKINGS ====================
      {
        name: "get_bookings",
        description: "Get list of room bookings",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "get_booking_details",
        description: "Get details of a specific booking",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            bookingId: { type: "string", description: "Booking ID" },
          },
          required: ["accessToken", "deviceId", "bookingId"],
        },
      },

      // ==================== SYSTEM ====================
      {
        name: "get_system_info",
        description: "Get device system information",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "restart_device",
        description: "Restart the device",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
      {
        name: "get_network_info",
        description: "Get device network information",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },

      // ==================== USER INTERFACE ====================
      {
        name: "send_ui_message",
        description: "Display a message on device UI",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            text: { type: "string", description: "Message text to display" },
            duration: {
              type: "number",
              description: "Duration in seconds (default: 5)",
            },
          },
          required: ["accessToken", "deviceId", "text"],
        },
      },
      {
        name: "clear_ui_message",
        description: "Clear message from device UI",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },

      // ==================== KIOSK MODE / WEB VIEW ====================
      {
        name: "open_web_kiosk",
        description:
          "Open a web page in kiosk/fullscreen mode on the device. Perfect for displaying dashboards, forms, or custom web applications.",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            url: {
              type: "string",
              description: "URL to display (must be HTTPS)",
            },
            title: {
              type: "string",
              description: "Optional title for the web view",
            },
            mode: {
              type: "string",
              enum: ["Modal", "Fullscreen"],
              description: "Display mode (default: Fullscreen)",
            },
          },
          required: ["accessToken", "deviceId", "url"],
        },
      },
      {
        name: "close_web_kiosk",
        description:
          "Close the web kiosk/webview and return to normal device UI",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },

      // ==================== PROXIMITY ====================
      {
        name: "get_proximity_status",
        description: "Get device proximity status (ultrasound pairing)",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },

      // ==================== DIAGNOSTICS ====================
      {
        name: "run_network_diagnostics",
        description: "Run network diagnostics to a target host",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
            targetHost: {
              type: "string",
              description: "Target host for diagnostics",
            },
          },
          required: ["accessToken", "deviceId", "targetHost"],
        },
      },
      {
        name: "get_diagnostic_results",
        description: "Get diagnostic results",
        inputSchema: {
          type: "object",
          properties: {
            accessToken: {
              type: "string",
              description: "Webex OAuth access token",
            },
            deviceId: { type: "string", description: "Webex device ID" },
          },
          required: ["accessToken", "deviceId"],
        },
      },
    ];
  }

  /**
   * Convert MCP tools to OpenAI function calling format
   */
  private getFunctionCallFormat(): any[] {
    return this.getTools().map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    }));
  }

  /**
   * Generate OpenAPI/Swagger specification
   */
  private getOpenAPISpec(): any {
    const tools = this.getTools();
    const paths: any = {};

    // Create a path for each tool
    tools.forEach((tool) => {
      paths[`/api/${tool.name}`] = {
        post: {
          summary: tool.description,
          operationId: tool.name,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: tool.inputSchema,
              },
            },
          },
          responses: {
            "200": {
              description: "Successful operation",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      success: { type: "boolean" },
                      data: { type: "object" },
                    },
                  },
                },
              },
            },
            "400": {
              description: "Bad request",
            },
            "500": {
              description: "Internal server error",
            },
          },
        },
      };
    });

    return {
      openapi: "3.0.0",
      info: {
        title: "RoomOS Device Control API",
        description:
          "REST API for controlling Cisco RoomOS devices via Webex Cloud API",
        version: "1.0.0",
      },
      servers: [
        {
          url: "http://localhost:3000",
          description: "Local development server",
        },
      ],
      paths: paths,
      components: {
        schemas: {
          Error: {
            type: "object",
            properties: {
              error: { type: "string" },
            },
          },
        },
      },
    };
  }

  /**
   * Start the server with HTTP transport
   */
  async startHTTP(port: number = 3000) {
    const httpServer = http.createServer(async (req, res) => {
      // Enable CORS
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");

      // Handle preflight
      if (req.method === "OPTIONS") {
        res.writeHead(200);
        res.end();
        return;
      }

      const url = parseUrl(req.url || "", true);

      // Health check endpoint
      if (url.pathname === "/health" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "healthy", version: "1.0.0" }));
        return;
      }

      // List tools endpoint (MCP format)
      if (url.pathname === "/tools" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ tools: this.getTools() }));
        return;
      }

      // MCP endpoint (alternative format for ServiceNow AI agents)
      if (url.pathname === "/mcp" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            name: "device-mcp-server",
            version: "1.0.0",
            description: "MCP Server for Cisco RoomOS Device Control",
            tools: this.getTools(),
          })
        );
        return;
      }

      // OpenAPI/Swagger specification endpoint
      if (url.pathname === "/openapi.json" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(this.getOpenAPISpec()));
        return;
      }

      // Function calling format endpoint (OpenAI-compatible)
      if (url.pathname === "/functions" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ functions: this.getFunctionCallFormat() }));
        return;
      }

      // RESTful API endpoints for each tool
      if (url.pathname?.startsWith("/api/") && req.method === "POST") {
        const toolName = url.pathname.substring(5); // Remove "/api/" prefix

        let body = "";
        req.on("data", (chunk) => {
          body += chunk.toString();
        });

        req.on("end", async () => {
          try {
            const args = JSON.parse(body);

            // Validate tool exists
            const tool = this.getTools().find((t) => t.name === toolName);
            if (!tool) {
              res.writeHead(404, { "Content-Type": "application/json" });
              res.end(
                JSON.stringify({ error: `Tool '${toolName}' not found` })
              );
              return;
            }

            // Special handling for list_devices
            if (toolName === "list_devices") {
              if (!args.accessToken) {
                res.writeHead(400, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ error: "Access token required" }));
                return;
              }
              const result = await WebexCloudClient.listDevices(
                args.accessToken
              );
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ success: true, data: result }));
              return;
            }

            // Validate authentication for other tools
            if (!args.accessToken || !args.deviceId) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(
                JSON.stringify({
                  error: "Authentication required: accessToken and deviceId",
                })
              );
              return;
            }

            // Create client and execute
            const cloudConfig: CloudDeviceConfig = {
              accessToken: args.accessToken,
              deviceId: args.deviceId,
            };
            const client = this.getClient(cloudConfig);
            const result = await this.handleToolCall(toolName, args, client);

            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: true, data: result }));
          } catch (error: any) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                success: false,
                error: error.message || "Internal server error",
              })
            );
          }
        });

        return;
      }

      // Call tool endpoint with streaming
      if (url.pathname === "/call-tool" && req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk.toString();
        });

        req.on("end", async () => {
          try {
            const request = JSON.parse(body);
            const { name, arguments: args } = request;

            if (!args) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "Arguments required" }));
              return;
            }

            // Set up streaming response
            res.writeHead(200, {
              "Content-Type": "application/json",
              "Transfer-Encoding": "chunked",
            });

            // Special handling for list_devices
            if (name === "list_devices") {
              if (!args.accessToken) {
                res.end(JSON.stringify({ error: "Access token required" }));
                return;
              }
              const result = await WebexCloudClient.listDevices(
                args.accessToken as string
              );
              res.end(JSON.stringify(result));
              return;
            }

            // Validate token authentication for all other tools
            if (!args.accessToken || !args.deviceId) {
              res.end(
                JSON.stringify({
                  error:
                    "Authentication required: accessToken and deviceId must be provided",
                })
              );
              return;
            }

            // Create Webex Cloud client
            const cloudConfig: CloudDeviceConfig = {
              accessToken: args.accessToken as string,
              deviceId: args.deviceId as string,
            };
            const client = this.getClient(cloudConfig);

            // Execute tool and stream response
            const result = await this.handleToolCall(name, args, client);
            res.end(JSON.stringify(result));
          } catch (error: any) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                error: error.message || "Internal server error",
              })
            );
          }
        });

        return;
      }

      // 404 for unknown routes
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    });

    httpServer.listen(port, () => {
      console.log(`RoomOS MCP Server running on http://localhost:${port}`);
      console.log(`Health check: http://localhost:${port}/health`);
      console.log(`List tools: http://localhost:${port}/tools`);
      console.log(`Call tool: POST http://localhost:${port}/call-tool`);
    });
  }

  /**
   * Start the server with stdio transport
   */
  async startStdio() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error("🔌 RoomOS MCP Server running on stdio");
  }
}

// Start the server in the appropriate mode
const PORT = parseInt(process.env.PORT || "3000", 10);
const server = new RoomOSMCPServer();

if (isStdio) {
  console.error(
    "📡 Starting in stdio mode (for Claude Desktop / MCP Inspector)"
  );
  server.startStdio().catch(console.error);
} else if (isHttp) {
  console.error("🌐 Starting in HTTP mode (streamable HTTP server)");
  server.startHTTP(PORT).catch(console.error);
}
