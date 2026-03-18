# Device MCP Server - Cisco RoomOS (Token-Based)

A Model Context Protocol (MCP) server that provides comprehensive access to Cisco RoomOS device APIs via **Webex Cloud API**. This server enables AI assistants and applications to control and monitor Cisco collaboration devices like Webex Room devices, Webex Boards, and other RoomOS-powered endpoints using OAuth tokens.

## Features

This MCP server provides access to all major RoomOS API categories:

### 📞 Call Control

- Dial calls (SIP, H323, Spark)
- Answer, disconnect, hold, and resume calls
- Get call status

### 🔊 Audio Control

- Set volume levels
- Mute/unmute microphones
- Toggle mute
- Get audio status

### 📹 Video Control

- Set main video source
- Enable/disable self-view
- Get video status

### 🎥 Camera Control

- Move camera (pan, tilt, zoom)
- Activate camera presets
- Store camera presets

### 💤 Standby Control

- Activate/deactivate standby mode
- Get standby status

### 📊 Presentation Control

- Start/stop presentation sharing
- Get presentation status

### 📅 Bookings

- Get room bookings list
- Get booking details

### 🖥️ System Management

- Get system information
- Restart device
- Get network information

### 💬 User Interface

- Send messages to device UI
- Clear UI messages
- Open web kiosk/fullscreen mode
- Close web kiosk

### 📡 Proximity

- Get proximity status (ultrasound pairing)

### 🔧 Diagnostics

- Run network diagnostics
- Get diagnostic results

## Installation

1. Clone the repository:

```bash
git clone <repository-url>
cd device-mcp-server
```

2. Install dependencies:

```bash
npm install
```

3. Build the project:

```bash
npm run build
```

## Usage

### Running the Server

The server runs as an HTTP server with streaming support:

```bash
npm start
```

**Default port:** 3000

**Custom port:**

```bash
PORT=8080 npm start
```

**Server will start on:**

- 🚀 Main server: `http://localhost:3000`
- 📋 Health check: `http://localhost:3000/health`
- 🔧 List tools: `http://localhost:3000/tools`
- ⚡ Call tool: `POST http://localhost:3000/call-tool`

### Configuration

**Token-Based Authentication via Webex Cloud API:**

You can provide the access token in two ways:

1. **Environment Variable (Recommended)**: Set `WEBEX_ACCESS_TOKEN` in your environment
2. **Per-Request**: Pass `accessToken` parameter with each tool call

**Configuration Options:**

- `WEBEX_ACCESS_TOKEN`: Webex OAuth access token (optional environment variable)
- `accessToken`: Webex OAuth access token (optional parameter - required if env var not set)
- `deviceId`: Webex device ID (required for all device-specific operations)
- `PORT`: Server port (default: 3001)
- `TRANSPORT`: Transport mode - "http" or "stdio" (default: stdio)

#### Environment Setup

Create a `.env` file in the project root:

```bash
# Webex Access Token (optional - can be provided per-request instead)
WEBEX_ACCESS_TOKEN=your_access_token_here

# Server Configuration (optional)
PORT=3001
TRANSPORT=http
```

#### Getting Your Access Token

Use the included OAuth helper to obtain your access token:

```bash
node oauth-helper.js
```

This will:

1. Open a browser for Webex authorization
2. Display your access token and refresh token
3. Save the tokens for use with the MCP server

See `OAUTH_SETUP_GUIDE.md` for detailed setup instructions.

#### Finding Your Device ID

**Easy Method: Use the `list_devices` tool**

Simply call the `list_devices` tool. If you set the `WEBEX_ACCESS_TOKEN` environment variable, you don't need to pass it:

**With environment variable:**

```json
{
  "name": "list_devices",
  "arguments": {}
}
```

**Without environment variable:**

```json
{
  "name": "list_devices",
  "arguments": {
    "accessToken": "YOUR_ACCESS_TOKEN"
  }
}
```

This will return all devices in your organization with:

- Device ID (use this for all subsequent commands)
- Display name
- Product type (e.g., "Webex Room Kit", "Webex Board")
- Workspace location
- Connection status

**Alternative: Manual API Call**

```bash
curl -X GET "https://webexapis.com/v1/devices" \
  -H "Authorization: Bearer YOUR_ACCESS_TOKEN"
```

### Example Tool Calls

**Note:** All examples below assume you have set `WEBEX_ACCESS_TOKEN` in your environment. If not, add `"accessToken": "YOUR_TOKEN"` to the arguments.

#### Step 1: List Available Devices

```json
{
  "name": "list_devices",
  "arguments": {}
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "Y2lzY29zcGFyazovL3VzL0RFVklDRS8xMjM0NTY=",
        "displayName": "Conference Room A",
        "product": "Webex Room Kit",
        "workspaceId": "...",
        "connectionStatus": "connected"
      },
      {
        "id": "Y2lzY29zcGFyazovL3VzL0RFVklDRS83ODkwMTI=",
        "displayName": "Board Room B",
        "product": "Webex Board 55",
        "workspaceId": "...",
        "connectionStatus": "connected"
      }
    ]
  }
}
```

#### Step 2: Use Device ID in Commands

#### Dial a Call

```json
{
  "name": "dial",
  "arguments": {
    "deviceId": "Y2lzY29zcGFya...",
    "number": "user@example.com",
    "protocol": "SIP"
  }
}
```

#### Set Volume

```json
{
  "name": "set_volume",
  "arguments": {
    "deviceId": "Y2lzY29zcGFya...",
    "level": 50
  }
}
```

#### Move Camera

```json
{
  "name": "move_camera",
  "arguments": {
    "deviceId": "Y2lzY29zcGFya...",
    "cameraId": 1,
    "pan": 0,
    "tilt": 0,
    "zoom": 5000
  }
}
```

#### Send UI Message

```json
{
  "name": "send_ui_message",
  "arguments": {
    "accessToken": "YOUR_WEBEX_ACCESS_TOKEN",
    "deviceId": "Y2lzY29zcGFya...",
    "text": "Hello from Webex Cloud API!",
    "duration": 10
  }
}
```

#### Get System Information

```json
{
  "name": "get_system_info",
  "arguments": {
    "accessToken": "YOUR_WEBEX_ACCESS_TOKEN",
    "deviceId": "Y2lzY29zcGFya..."
  }
}
```

## Integration

### HTTP API

The server provides a simple HTTP API:

**List available tools:**

```bash
curl http://localhost:3000/tools
```

**Call a tool:**

```bash
curl -X POST http://localhost:3000/call-tool \
  -H "Content-Type: application/json" \
  -d '{
    "name": "send_ui_message",
    "arguments": {
      "accessToken": "YOUR_TOKEN",
      "deviceId": "DEVICE_ID",
      "text": "Hello!",
      "duration": 5
    }
  }'
```

See `HTTP_API.md` for complete API documentation.

### Client Integration

Any HTTP client can integrate with the server:

- Web browsers (JavaScript fetch)
- Python requests
- Node.js axios/fetch
- curl
- Postman
- Any language with HTTP support

The server supports streaming responses via chunked transfer encoding.

## API Categories

### Device Discovery Tools

| Tool           | Description                               |
| -------------- | ----------------------------------------- |
| `list_devices` | List all devices (only needs accessToken) |

### Call Control Tools

| Tool              | Description              |
| ----------------- | ------------------------ |
| `dial`            | Dial a number or SIP URI |
| `answer_call`     | Answer incoming call     |
| `disconnect_call` | Disconnect active call   |
| `hold_call`       | Put call on hold         |
| `resume_call`     | Resume held call         |
| `get_call_status` | Get call status          |

### Audio Control Tools

| Tool                 | Description          |
| -------------------- | -------------------- |
| `set_volume`         | Set volume (0-100)   |
| `mute_microphones`   | Mute all microphones |
| `unmute_microphones` | Unmute microphones   |
| `toggle_mute`        | Toggle mute status   |
| `get_audio_status`   | Get audio status     |

### Video Control Tools

| Tool                    | Description           |
| ----------------------- | --------------------- |
| `set_main_video_source` | Set main video source |
| `enable_self_view`      | Enable self-view      |
| `disable_self_view`     | Disable self-view     |
| `get_video_status`      | Get video status      |

### Camera Control Tools

| Tool                     | Description       |
| ------------------------ | ----------------- |
| `move_camera`            | Move camera (PTZ) |
| `activate_camera_preset` | Activate preset   |
| `store_camera_preset`    | Store preset      |

### Standby Control Tools

| Tool                 | Description        |
| -------------------- | ------------------ |
| `activate_standby`   | Enter standby      |
| `deactivate_standby` | Exit standby       |
| `get_standby_status` | Get standby status |

### Presentation Tools

| Tool                      | Description      |
| ------------------------- | ---------------- |
| `start_presentation`      | Start presenting |
| `stop_presentation`       | Stop presenting  |
| `get_presentation_status` | Get status       |

### Booking Tools

| Tool                  | Description         |
| --------------------- | ------------------- |
| `get_bookings`        | List bookings       |
| `get_booking_details` | Get booking details |

### System Tools

| Tool               | Description         |
| ------------------ | ------------------- |
| `get_system_info`  | System information  |
| `restart_device`   | Restart device      |
| `get_network_info` | Network information |

### UI Tools

| Tool               | Description               |
| ------------------ | ------------------------- |
| `send_ui_message`  | Display message           |
| `clear_ui_message` | Clear message             |
| `open_web_kiosk`   | Open web kiosk/fullscreen |
| `close_web_kiosk`  | Close web kiosk           |

### Proximity Tools

| Tool                   | Description      |
| ---------------------- | ---------------- |
| `get_proximity_status` | Proximity status |

### Diagnostic Tools

| Tool                      | Description     |
| ------------------------- | --------------- |
| `run_network_diagnostics` | Run diagnostics |
| `get_diagnostic_results`  | Get results     |

## Security Considerations

- Access tokens are passed with each request (no persistent storage in MCP server)
- Store access tokens and refresh tokens securely
- Use refresh tokens to obtain new access tokens when they expire
- Consider using environment variables for tokens in production
- Follow OAuth 2.0 best practices for token management

## Development

### Build

```bash
npm run build
```

### Watch Mode

```bash
npm run dev
```

## RoomOS API Reference

This server implements the Cisco RoomOS xAPI. For detailed API documentation, visit:

- [roomos.cisco.com](https://roomos.cisco.com)
- [Cisco RoomOS API Reference Guide](https://www.cisco.com/c/dam/en/us/td/docs/telepresence/endpoint/roomos-111/api-reference-guide-roomos-111.pdf)

## Requirements

- Node.js 18 or higher
- TypeScript 5.x
- Webex Integration credentials (for OAuth)
- Cisco RoomOS device registered to Webex
- Webex access token and device ID

## License

MIT

## Contributing

Contributions are welcome! Please feel free to submit pull requests or open issues.

## Support

For issues related to:

- This MCP server: Open an issue in this repository
- RoomOS APIs: Consult Cisco documentation
- MCP Protocol: Visit [modelcontextprotocol.io](https://modelcontextprotocol.io)
