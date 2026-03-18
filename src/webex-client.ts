import axios, { AxiosInstance } from "axios";
import { CloudDeviceConfig, RoomOSResponse } from "./types.js";

export class WebexCloudClient {
  private client: AxiosInstance;
  private config: CloudDeviceConfig;
  private baseURL = "https://webexapis.com/v1";

  constructor(config: CloudDeviceConfig) {
    this.config = config;

    // Create axios instance with Bearer token authentication
    this.client = axios.create({
      baseURL: this.baseURL,
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        "Content-Type": "application/json",
      },
      timeout: 30000,
    });
  }

  private async executeCommand(
    command: string,
    params?: Record<string, any>
  ): Promise<RoomOSResponse> {
    try {
      const url = `/xapi/command/${command.replace(/\./g, ".")}`;
      const payload = {
        deviceId: this.config.deviceId,
        arguments: params || {},
      };
      console.error("[WebexClient] Executing command:", command);
      console.error("[WebexClient] URL:", url);
      console.error("[WebexClient] Payload:", JSON.stringify(payload, null, 2));

      const response = await this.client.post(url, payload);
      return { success: true, data: response.data };
    } catch (error: any) {
      console.error("[WebexClient] Error details:", {
        status: error.response?.status,
        statusText: error.response?.statusText,
        data: error.response?.data,
        message: error.message,
      });
      const errorMsg = error.response?.data?.message || error.message;
      const fullError = `${errorMsg} (Status: ${
        error.response?.status || "unknown"
      })`;
      return {
        success: false,
        error: fullError,
        data: error.response?.data,
      };
    }
  }

  private async getStatus(path: string): Promise<RoomOSResponse> {
    try {
      const response = await this.client.get(
        `/xapi/status/${path.replace(/\./g, "/")}`,
        {
          params: {
            deviceId: this.config.deviceId,
          },
        }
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

  async dial(
    number: string,
    protocol: "SIP" | "H323" | "Spark" = "SIP"
  ): Promise<RoomOSResponse> {
    return this.executeCommand("Dial", { Number: number, Protocol: protocol });
  }

  async answerCall(callId?: string): Promise<RoomOSResponse> {
    const params = callId ? { CallId: callId } : {};
    return this.executeCommand("Call.Accept", params);
  }

  async disconnectCall(callId?: string): Promise<RoomOSResponse> {
    const params = callId ? { CallId: callId } : {};
    return this.executeCommand("Call.Disconnect", params);
  }

  async holdCall(callId?: string): Promise<RoomOSResponse> {
    const params = callId ? { CallId: callId } : {};
    return this.executeCommand("Call.Hold", params);
  }

  async resumeCall(callId?: string): Promise<RoomOSResponse> {
    const params = callId ? { CallId: callId } : {};
    return this.executeCommand("Call.Resume", params);
  }

  async getCallStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Call");
  }

  // ==================== AUDIO CONTROL ====================

  async setVolume(level: number): Promise<RoomOSResponse> {
    return this.executeCommand("Audio.Volume.Set", { Level: level });
  }

  async muteMicrophones(): Promise<RoomOSResponse> {
    return this.executeCommand("Audio.Microphones.Mute");
  }

  async unmuteMicrophones(): Promise<RoomOSResponse> {
    return this.executeCommand("Audio.Microphones.Unmute");
  }

  async toggleMute(): Promise<RoomOSResponse> {
    return this.executeCommand("Audio.Microphones.ToggleMute");
  }

  async getAudioStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Audio");
  }

  // ==================== VIDEO CONTROL ====================

  async setMainVideoSource(sourceId: number): Promise<RoomOSResponse> {
    return this.executeCommand("Video.Input.SetMainVideoSource", {
      SourceId: sourceId,
    });
  }

  async enableSelfView(): Promise<RoomOSResponse> {
    return this.executeCommand("Video.Selfview.Set", { Mode: "On" });
  }

  async disableSelfView(): Promise<RoomOSResponse> {
    return this.executeCommand("Video.Selfview.Set", { Mode: "Off" });
  }

  async getVideoStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Video");
  }

  // ==================== CAMERA CONTROL ====================

  async moveCamera(cameraId: number, position: any): Promise<RoomOSResponse> {
    const params: any = { CameraId: cameraId };
    if (position.pan !== undefined) params.Pan = position.pan;
    if (position.tilt !== undefined) params.Tilt = position.tilt;
    if (position.zoom !== undefined) params.Zoom = position.zoom;
    return this.executeCommand("Camera.PositionSet", params);
  }

  async activateCameraPreset(presetId: number): Promise<RoomOSResponse> {
    return this.executeCommand("Camera.Preset.Activate", {
      PresetId: presetId,
    });
  }

  async storeCameraPreset(presetId: number): Promise<RoomOSResponse> {
    return this.executeCommand("Camera.Preset.Store", { PresetId: presetId });
  }

  // ==================== STANDBY CONTROL ====================

  async activateStandby(): Promise<RoomOSResponse> {
    return this.executeCommand("Standby.Activate");
  }

  async deactivateStandby(): Promise<RoomOSResponse> {
    return this.executeCommand("Standby.Deactivate");
  }

  async getStandbyStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Standby");
  }

  // ==================== PRESENTATION CONTROL ====================

  async startPresentation(sourceId?: number): Promise<RoomOSResponse> {
    const params = sourceId ? { PresentationSource: sourceId } : {};
    return this.executeCommand("Presentation.Start", params);
  }

  async stopPresentation(): Promise<RoomOSResponse> {
    return this.executeCommand("Presentation.Stop");
  }

  async getPresentationStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Conference.Presentation");
  }

  // ==================== BOOKINGS ====================

  async getBookings(): Promise<RoomOSResponse> {
    return this.executeCommand("Bookings.List");
  }

  async getBookingDetails(bookingId: string): Promise<RoomOSResponse> {
    return this.executeCommand("Bookings.Get", { Id: bookingId });
  }

  // ==================== SYSTEM ====================

  async getSystemInfo(): Promise<RoomOSResponse> {
    return this.getStatus("SystemUnit");
  }

  async restartDevice(): Promise<RoomOSResponse> {
    return this.executeCommand("SystemUnit.Boot");
  }

  async getNetworkInfo(): Promise<RoomOSResponse> {
    return this.getStatus("Network");
  }

  // ==================== USER INTERFACE ====================

  async sendUIMessage(
    text: string,
    duration: number = 5
  ): Promise<RoomOSResponse> {
    return this.executeCommand("UserInterface.Message.Alert.Display", {
      Text: text,
      Duration: duration,
    });
  }

  async clearUIMessage(): Promise<RoomOSResponse> {
    return this.executeCommand("UserInterface.Message.Alert.Clear");
  }

  // ==================== KIOSK MODE / WEB VIEW ====================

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

  async closeWebKiosk(): Promise<RoomOSResponse> {
    return this.executeCommand("UserInterface.WebView.Clear");
  }

  // ==================== PROXIMITY ====================

  async getProximityStatus(): Promise<RoomOSResponse> {
    return this.getStatus("Proximity");
  }

  // ==================== DIAGNOSTICS ====================

  async runNetworkDiagnostics(host: string): Promise<RoomOSResponse> {
    return this.executeCommand("Diagnostics.Run", {
      Service: "Network",
      Target: host,
    });
  }

  async getDiagnosticResults(): Promise<RoomOSResponse> {
    return this.getStatus("Diagnostics");
  }

  // ==================== DEVICE DISCOVERY ====================

  /**
   * List all devices accessible with the access token
   * This is a static method that doesn't require a deviceId
   */
  static async listDevices(accessToken: string): Promise<RoomOSResponse> {
    try {
      const response = await axios.get("https://webexapis.com/v1/devices", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        timeout: 30000,
      });
      return { success: true, data: response.data };
    } catch (error: any) {
      return {
        success: false,
        error: error.response?.data?.message || error.message,
      };
    }
  }
}
