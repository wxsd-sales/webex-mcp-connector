#!/usr/bin/env node

import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { randomUUID } from "crypto";
import { z } from "zod";
import { WebexCloudClient } from "./webex-client.js";
import type { CloudDeviceConfig, RoomOSResponse } from "./types.js";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, "..", ".env") });

const SERVER_NAME = "device-mcp-server";
const SERVER_VERSION = "1.0.0";

const DEFAULT_ACCESS_TOKEN = process.env.WEBEX_ACCESS_TOKEN || "";

//json to zod: https://github.com/modelcontextprotocol/typescript-sdk/tree/main?tab=readme-ov-file#installation
function convertJsonSchemaToZod(properties: any, required: string[] = []) {
  if (!properties || typeof properties !== "object") {
    return {};
  }

  const zodSchema: Record<string, any> = {};

  for (const [key, prop] of Object.entries(properties)) {
    const typedProp = prop as any;
    let zodType: any;

    if (typedProp.type === "string") {
      zodType = z.string();
    } else if (typedProp.type === "number") {
      zodType = z.number();
    } else if (typedProp.type === "integer") {
      zodType = z.number().int();
    } else if (typedProp.type === "boolean") {
      zodType = z.boolean();
    } else if (typedProp.type === "array") {
      zodType = z.array(z.any());
    } else if (typedProp.type === "object") {
      zodType = z.object({});
    } else {
      zodType = z.string();
    }

    if (!required.includes(key)) {
      zodType = zodType.optional();
    }

    zodSchema[key] = zodType;
  }

  return zodSchema;
}

async function createMcpServer() {
  const server = new McpServer(
    {
      name: SERVER_NAME,
      version: SERVER_VERSION,
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  const clients = new Map<string, WebexCloudClient>();

  const getClient = (config: CloudDeviceConfig): WebexCloudClient => {
    const key = `${config.deviceId}:${config.accessToken}`;
    if (!clients.has(key)) {
      clients.set(key, new WebexCloudClient(config));
    }
    return clients.get(key)!;
  };

  const tools = [
    {
      name: "list_devices",
      description:
        "List all Webex devices accessible with your access token. Use this first to discover available devices and get their deviceId for subsequent commands.",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
        },
        required: [],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        return await WebexCloudClient.listDevices(accessToken);
      },
    },
    {
      name: "dial",
      description: "Dial a number or SIP URI to start a call",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          number: { type: "string" },
          protocol: { type: "string", enum: ["SIP", "H323", "Spark"] },
        },
        required: ["deviceId", "number"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.dial(args.number, args.protocol || "SIP");
      },
    },
    {
      name: "answer_call",
      description: "Answer an incoming call",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          callId: { type: "number" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.answerCall(args.callId);
      },
    },
    {
      name: "disconnect_call",
      description: "Disconnect an active call",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          callId: { type: "number" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.disconnectCall(args.callId);
      },
    },
    {
      name: "hold_call",
      description: "Put a call on hold",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          callId: { type: "number" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.holdCall(args.callId);
      },
    },
    {
      name: "resume_call",
      description: "Resume a call that is on hold",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          callId: { type: "number" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.resumeCall(args.callId);
      },
    },
    {
      name: "get_call_status",
      description: "Get current call status",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.getCallStatus();
      },
    },
    {
      name: "set_volume",
      description: "Set audio volume level (0-100)",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          level: { type: "number" },
        },
        required: ["deviceId", "level"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.setVolume(args.level);
      },
    },
    {
      name: "mute_microphones",
      description: "Mute all microphones",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.muteMicrophones();
      },
    },
    {
      name: "unmute_microphones",
      description: "Unmute all microphones",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.unmuteMicrophones();
      },
    },
    {
      name: "toggle_mute",
      description: "Toggle microphone mute status",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.toggleMute();
      },
    },
    {
      name: "get_audio_status",
      description: "Get current audio status",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.getAudioStatus();
      },
    },
    {
      name: "set_main_video_source",
      description: "Set the main video source",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          sourceId: { type: "number" },
        },
        required: ["deviceId", "sourceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.setMainVideoSource(args.sourceId);
      },
    },
    {
      name: "enable_self_view",
      description: "Enable self-view video",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.enableSelfView();
      },
    },
    {
      name: "disable_self_view",
      description: "Disable self-view video",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.disableSelfView();
      },
    },
    {
      name: "get_video_status",
      description: "Get current video status",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.getVideoStatus();
      },
    },
    {
      name: "move_camera",
      description: "Move camera position (pan, tilt, zoom)",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          cameraId: { type: "number" },
          pan: { type: "number" },
          tilt: { type: "number" },
          zoom: { type: "number" },
        },
        required: ["deviceId", "cameraId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.moveCamera(args.cameraId, {
          pan: args.pan,
          tilt: args.tilt,
          zoom: args.zoom,
        });
      },
    },
    {
      name: "activate_camera_preset",
      description: "Activate a saved camera preset",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          presetId: { type: "number" },
        },
        required: ["deviceId", "presetId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.activateCameraPreset(args.presetId);
      },
    },
    {
      name: "store_camera_preset",
      description: "Store current camera position as a preset",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          presetId: { type: "number" },
        },
        required: ["deviceId", "presetId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.storeCameraPreset(args.presetId);
      },
    },
    {
      name: "activate_standby",
      description: "Put device into standby mode",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.activateStandby();
      },
    },
    {
      name: "deactivate_standby",
      description: "Wake device from standby mode",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.deactivateStandby();
      },
    },
    {
      name: "get_standby_status",
      description: "Get device standby status",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.getStandbyStatus();
      },
    },
    {
      name: "start_presentation",
      description: "Start sharing presentation",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          sourceId: { type: "number" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.startPresentation(args.sourceId);
      },
    },
    {
      name: "stop_presentation",
      description: "Stop sharing presentation",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.stopPresentation();
      },
    },
    {
      name: "get_presentation_status",
      description: "Get presentation status",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.getPresentationStatus();
      },
    },
    {
      name: "get_bookings",
      description: "Get list of room bookings",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.getBookings();
      },
    },
    {
      name: "get_booking_details",
      description: "Get details of a specific booking",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          bookingId: { type: "string" },
        },
        required: ["deviceId", "bookingId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.getBookingDetails(args.bookingId);
      },
    },
    {
      name: "get_system_info",
      description: "Get device system information",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.getSystemInfo();
      },
    },
    {
      name: "restart_device",
      description: "Restart the device",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.restartDevice();
      },
    },
    {
      name: "get_network_info",
      description: "Get device network information",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.getNetworkInfo();
      },
    },
    {
      name: "send_ui_message",
      description: "Display a message on device UI",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          text: { type: "string" },
          duration: { type: "number" },
        },
        required: ["deviceId", "text"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.sendUIMessage(args.text, args.duration);
      },
    },
    {
      name: "clear_ui_message",
      description: "Clear message from device UI",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.clearUIMessage();
      },
    },
    {
      name: "open_web_kiosk",
      description:
        "Open a web page in kiosk/fullscreen mode on the device. Perfect for displaying dashboards, forms, or custom web applications.",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          url: { type: "string" },
          title: { type: "string" },
          mode: { type: "string", enum: ["Modal", "Fullscreen"] },
        },
        required: ["deviceId", "url"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.openWebKiosk(args.url, args.title, args.mode);
      },
    },
    {
      name: "close_web_kiosk",
      description: "Close the web kiosk/webview and return to normal device UI",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.closeWebKiosk();
      },
    },
    {
      name: "get_proximity_status",
      description: "Get device proximity status (ultrasound pairing)",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.getProximityStatus();
      },
    },
    {
      name: "run_network_diagnostics",
      description: "Run network diagnostics to a target host",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
          targetHost: { type: "string" },
        },
        required: ["deviceId", "targetHost"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.runNetworkDiagnostics(args.targetHost);
      },
    },
    {
      name: "get_diagnostic_results",
      description: "Get diagnostic results",
      parameters: {
        type: "object",
        properties: {
          accessToken: {
            type: "string",
            description:
              "Webex access token (optional if WEBEX_ACCESS_TOKEN env var is set)",
          },
          deviceId: { type: "string" },
        },
        required: ["deviceId"],
      },
      handler: async (args: any) => {
        const accessToken = args.accessToken || DEFAULT_ACCESS_TOKEN;
        const client = getClient({
          accessToken: accessToken,
          deviceId: args.deviceId,
        });
        return await client.getDiagnosticResults();
      },
    },
  ];

  console.error(`[MCP Server] Registering ${tools.length} tools`);

  // Register each tool : https://modelcontextprotocol.io/specification/2025-11-25/server/tools#message-flow
  for (const tool of tools) {
    try {
      server.registerTool(
        tool.name,
        {
          title: tool.name
            .replace(/_/g, " ")
            .replace(/\b\w/g, (l) => l.toUpperCase()),
          description: tool.description,
          inputSchema: convertJsonSchemaToZod(
            tool.parameters.properties || {},
            tool.parameters.required || []
          ),
        },
        async (args: any) => {
          try {
            const result = await tool.handler(args);
            return {
              content: [
                {
                  type: "text",
                  text: JSON.stringify(result, null, 2),
                },
              ],
            };
          } catch (error: any) {
            console.error(`[MCP Server] Tool ${tool.name} error:`, error);
            return {
              content: [
                {
                  type: "text",
                  text: `Error: ${error.message}`,
                },
              ],
              isError: true,
            };
          }
        }
      );
    } catch (error) {
      console.error(
        `[MCP Server] Failed to register tool ${tool.name}:`,
        error
      );
    }
  }

  return server;
}

async function run() {
  const args = process.argv.slice(2);
  const modeFromEnv = (
    process.env.TRANSPORT ||
    process.env.MCP_MODE ||
    process.env.MODE
  )?.toLowerCase();
  const isHTTP = args.includes("--http") || modeFromEnv === "http";

  const mode = isHTTP ? "HTTP" : "STDIO";
  console.error(`[MCP Server] Mode: ${mode}`);

  if (isHTTP) {
    // HTTP mode with Express + StreamableHTTP
    const app = express();
    app.use(express.json());
    app.use(
      cors({
        origin: "*",
        exposedHeaders: ["mcp-session-id"],
      })
    );

    const transports: Record<string, any> = {};

    // Health check
    app.get("/health", (req, res) => {
      res.json({
        status: "healthy",
        mode: "HTTP",
        protocol: "MCP",
        server: SERVER_NAME,
        version: SERVER_VERSION,
        tools: 29,
      });
    });

    // Session management : https://modelcontextprotocol.io/specification/2025-11-25/basic/transports#session-management
    app.post("/mcp", async (req, res) => {
      const sessionId = req.headers["mcp-session-id"] as string;

      try {
        let transport: StreamableHTTPServerTransport | undefined;

        if (sessionId && transports[sessionId]) {
          transport = transports[sessionId];
        } else if (!sessionId && isInitializeRequest(req.body)) {
          transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (sessionId: string) => {
              transports[sessionId] = transport!;
              console.error(`[HTTP] New session initialized: ${sessionId}`);
            },
            onsessionclosed: (sessionId: string) => {
              delete transports[sessionId];
              console.error(`[HTTP] Session closed: ${sessionId}`);
            },
          });

          transport.onclose = () => {
            if ((transport as any).sessionId) {
              delete transports[(transport as any).sessionId];
            }
          };

          const server = await createMcpServer();
          await server.connect(transport);
        } else {
          res.status(400).json({
            jsonrpc: "2.0",
            error: {
              code: -32000,
              message: "Bad Request: No valid session ID provided",
            },
            id: null,
          });
          return;
        }

        if (transport) {
          await transport.handleRequest(req, res, req.body);
        }
      } catch (error) {
        console.error("[HTTP] Request handling error:", error);
        if (!res.headersSent) {
          res.status(500).json({
            jsonrpc: "2.0",
            error: { code: -32603, message: "Internal server error" },
            id: null,
          });
        }
      }
    });

    // DELETE endpoint for session termination
    app.delete("/mcp", async (req, res) => {
      const sessionId = req.headers["mcp-session-id"] as string;
      if (!sessionId || !transports[sessionId]) {
        res.status(400).send("Invalid or missing session ID");
        return;
      }

      const transport = transports[sessionId];
      await transport.handleRequest(req, res);
    });

    const port = process.env.PORT || 3001;
    app.listen(port, () => {
      console.error(`[HTTP Server] running on port ${port}`);
      console.error(
        `[HTTP Server] Health check: http://localhost:${port}/health`
      );
      console.error(`[HTTP Server] MCP endpoint: http://localhost:${port}/mcp`);
    });
  } else {
    // STDIO mode
    console.error("[MCP Server] Starting in STDIO mode");
    const server = await createMcpServer();

    process.on("SIGINT", async () => {
      console.error("[MCP Server] Shutting down...");
      await server.close();
      process.exit(0);
    });

    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("[MCP Server] Connected via STDIO transport");
  }
}

run().catch(console.error);
