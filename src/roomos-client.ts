import axios, { AxiosInstance } from "axios";
import https from "https";
import {
  DeviceConfig,
  RoomOSResponse,
  CallStatus,
  AudioSettings,
  VideoSettings,
  StandbySettings,
  CameraPosition,
  BookingInfo,
  ProximityStatus,
  SystemInfo,
} from "./types.js";

/**
 * RoomOS API Client
 * Handles communication with Cisco RoomOS devices via xAPI
 */
export class RoomOSClient {
  private client: AxiosInstance;
  private config: DeviceConfig;

  constructor(config: DeviceConfig) {
    this.config = config;

    // Create axios instance with basic auth and SSL verification disabled
    this.client = axios.create({
      baseURL: `https://${config.host}:${config.port || 443}`,
      auth: {
        username: config.username,
        password: config.password,
      },
      headers: {
        "Content-Type": "text/xml",
      },
      httpsAgent: new https.Agent({
        rejectUnauthorized: false, // For self-signed certificates
      }),
      timeout: 30000,
    });
  }

  /**
   * Execute xCommand
   */
  private async executeCommand(
    command: string,
    params?: Record<string, any>
  ): Promise<RoomOSResponse> {
    try {
      // Build XML command from command path and params
      const xml = this.buildXmlCommand(command, params);
      const response = await this.client.post("/putxml", xml);
      return { success: true, data: response.data };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.message || error.message,
      };
    }
  }

  /**
   * Build XML command from command path and parameters
   */
  private buildXmlCommand(
    command: string,
    params?: Record<string, any>
  ): string {
    const parts = command.split(".");
    let xml = "<Command>\n";

    // Build nested XML structure
    for (const part of parts) {
      xml += `  <${part}>\n`;
    }

    // Add parameters if any
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        xml += `    <${key}>${value}</${key}>\n`;
      }
    }

    // Close tags in reverse order
    for (let i = parts.length - 1; i >= 0; i--) {
      xml += `  </${parts[i]}>\n`;
    }

    xml += "</Command>";
    return xml;
  }

  /**
   * Get xStatus
   */
  private async getStatus(path: string): Promise<RoomOSResponse> {
    try {
      const response = await this.client.get(
        `/status.xml?location=${encodeURIComponent(path)}`
      );
      return { success: true, data: response.data };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.message || error.message,
      };
    }
  }

  /**
   * Set xConfiguration
   */
  private async setConfiguration(
    path: string,
    value: any
  ): Promise<RoomOSResponse> {
    try {
      const response = await this.client.post("/putxml", {
        XmlDoc: {
          Configuration: {
            [path]: value,
          },
        },
      });
      return { success: true, data: response.data };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.message || error.message,
      };
    }
  }

  /**
   * Get xConfiguration
   */
  private async getConfiguration(path: string): Promise<RoomOSResponse> {
    try {
      const response = await this.client.get(
        `/configuration.xml?location=${encodeURIComponent(path)}`
      );
      return { success: true, data: response.data };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.message || error.message,
      };
    }
  }

  // ==================== CALL CONTROL ====================

  /**
   * Dial a number or SIP URI
   */
  async dial(
    number: string,
    protocol: "SIP" | "H323" | "Spark" = "SIP"
  ): Promise<RoomOSResponse> {
    return this.executeCommand("Dial", { Number: number, Protocol: protocol });
  }

  /**
   * Answer incoming call
   */
  async answerCall(callId?: string): Promise<RoomOSResponse> {
    const params = callId ? { CallId: callId } : {};
    return this.executeCommand("Call.Accept", params);
  }

  /**
   * Disconnect call
   */
  async disconnectCall(callId?: string): Promise<RoomOSResponse> {
    const params = callId ? { CallId: callId } : {};
    return this.executeCommand("Call.Disconnect", params);
  }

  /**
   * Hold call
   */
  async holdCall(callId?: string): Promise<RoomOSResponse> {
    const params = callId ? { CallId: callId } : {};
    return this.executeCommand("Call.Hold", params);
  }

  /**
   * Resume call
   */
  async resumeCall(callId?: string): Promise<RoomOSResponse> {
    const params = callId ? { CallId: callId } : {};
    return this.executeCommand("Call.Resume", params);
  }

  /**
   * Get call status
   */
  async getCallStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Call");
  }

  // ==================== AUDIO CONTROL ====================

  /**
   * Set audio volume
   */
  async setVolume(level: number): Promise<RoomOSResponse> {
    return this.executeCommand("Audio.Volume.Set", { Level: level });
  }

  /**
   * Mute microphones
   */
  async muteMicrophones(): Promise<RoomOSResponse> {
    return this.executeCommand("Audio.Microphones.Mute");
  }

  /**
   * Unmute microphones
   */
  async unmuteMicrophones(): Promise<RoomOSResponse> {
    return this.executeCommand("Audio.Microphones.Unmute");
  }

  /**
   * Toggle mute
   */
  async toggleMute(): Promise<RoomOSResponse> {
    return this.executeCommand("Audio.Microphones.ToggleMute");
  }

  /**
   * Get audio status
   */
  async getAudioStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Audio");
  }

  // ==================== VIDEO CONTROL ====================

  /**
   * Set main video source
   */
  async setMainVideoSource(sourceId: number): Promise<RoomOSResponse> {
    return this.executeCommand("Video.Input.SetMainVideoSource", {
      SourceId: sourceId,
    });
  }

  /**
   * Enable self-view
   */
  async enableSelfView(): Promise<RoomOSResponse> {
    return this.executeCommand("Video.Selfview.Set", { Mode: "On" });
  }

  /**
   * Disable self-view
   */
  async disableSelfView(): Promise<RoomOSResponse> {
    return this.executeCommand("Video.Selfview.Set", { Mode: "Off" });
  }

  /**
   * Get video status
   */
  async getVideoStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Video");
  }

  // ==================== CAMERA CONTROL ====================

  /**
   * Move camera (pan, tilt, zoom)
   */
  async moveCamera(
    cameraId: number,
    position: CameraPosition
  ): Promise<RoomOSResponse> {
    const params: any = { CameraId: cameraId };

    if (position.pan !== undefined) {
      params.Pan = position.pan;
    }
    if (position.tilt !== undefined) {
      params.Tilt = position.tilt;
    }
    if (position.zoom !== undefined) {
      params.Zoom = position.zoom;
    }

    return this.executeCommand("Camera.PositionSet", params);
  }

  /**
   * Activate camera preset
   */
  async activateCameraPreset(presetId: number): Promise<RoomOSResponse> {
    return this.executeCommand("Camera.Preset.Activate", {
      PresetId: presetId,
    });
  }

  /**
   * Store camera preset
   */
  async storeCameraPreset(presetId: number): Promise<RoomOSResponse> {
    return this.executeCommand("Camera.Preset.Store", { PresetId: presetId });
  }

  // ==================== STANDBY CONTROL ====================

  /**
   * Activate standby
   */
  async activateStandby(): Promise<RoomOSResponse> {
    return this.executeCommand("Standby.Activate");
  }

  /**
   * Deactivate standby
   */
  async deactivateStandby(): Promise<RoomOSResponse> {
    return this.executeCommand("Standby.Deactivate");
  }

  /**
   * Get standby status
   */
  async getStandbyStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Standby");
  }

  // ==================== PRESENTATION CONTROL ====================

  /**
   * Start presenting
   */
  async startPresentation(sourceId?: number): Promise<RoomOSResponse> {
    const params = sourceId ? { PresentationSource: sourceId } : {};
    return this.executeCommand("Presentation.Start", params);
  }

  /**
   * Stop presenting
   */
  async stopPresentation(): Promise<RoomOSResponse> {
    return this.executeCommand("Presentation.Stop");
  }

  /**
   * Get presentation status
   */
  async getPresentationStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Conference.Presentation");
  }

  // ==================== BOOKINGS ====================

  /**
   * Get bookings list
   */
  async getBookings(): Promise<RoomOSResponse> {
    return this.executeCommand("Bookings.List");
  }

  /**
   * Get booking details
   */
  async getBookingDetails(bookingId: string): Promise<RoomOSResponse> {
    return this.executeCommand("Bookings.Get", { Id: bookingId });
  }

  // ==================== SYSTEM ====================

  /**
   * Get system information
   */
  async getSystemInfo(): Promise<RoomOSResponse> {
    return this.getStatus("SystemUnit");
  }

  /**
   * Restart device
   */
  async restartDevice(): Promise<RoomOSResponse> {
    return this.executeCommand("SystemUnit.Boot");
  }

  /**
   * Get network information
   */
  async getNetworkInfo(): Promise<RoomOSResponse> {
    return this.getStatus("Network");
  }

  // ==================== USER INTERFACE ====================

  /**
   * Send message to UI
   */
  async sendUIMessage(
    text: string,
    duration: number = 5
  ): Promise<RoomOSResponse> {
    return this.executeCommand("UserInterface.Message.Alert.Display", {
      Text: text,
      Duration: duration,
    });
  }

  /**
   * Clear UI message
   */
  async clearUIMessage(): Promise<RoomOSResponse> {
    return this.executeCommand("UserInterface.Message.Alert.Clear");
  }

  // ==================== KIOSK MODE / WEB VIEW ====================

  /**
   * Open a web page in kiosk/fullscreen mode
   */
  async openWebKiosk(
    url: string,
    title?: string,
    mode: "Modal" | "Fullscreen" = "Fullscreen"
  ): Promise<RoomOSResponse> {
    const params: any = { Url: url, Mode: mode };
    if (title) {
      params.Title = title;
    }
    return this.executeCommand("UserInterface.WebView.Display", params);
  }

  /**
   * Close the web kiosk/webview
   */
  async closeWebKiosk(): Promise<RoomOSResponse> {
    return this.executeCommand("UserInterface.WebView.Clear");
  }

  // ==================== PROXIMITY ====================

  /**
   * Get proximity status
   */
  async getProximityStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Proximity");
  }

  // ==================== DIAGNOSTICS ====================

  /**
   * Run network diagnostics
   */
  async runNetworkDiagnostics(host: string): Promise<RoomOSResponse> {
    return this.executeCommand("Diagnostics.Run", {
      Service: "Network",
      Target: host,
    });
  }

  /**
   * Get diagnostic results
   */
  async getDiagnosticResults(): Promise<RoomOSResponse> {
    return this.getStatus("Diagnostics");
  }
}
