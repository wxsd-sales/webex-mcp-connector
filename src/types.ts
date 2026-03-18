/**
 * RoomOS Device Configuration - Local Access
 */
export interface DeviceConfig {
  host: string;
  username: string;
  password: string;
  port?: number;
}

/**
 * RoomOS Device Configuration - Cloud Access (Token-based)
 */
export interface CloudDeviceConfig {
  accessToken: string;
  deviceId: string;
}

/**
 * RoomOS API Response
 */
export interface RoomOSResponse {
  success: boolean;
  data?: any;
  error?: string;
}

/**
 * Call Status
 */
export interface CallStatus {
  callId?: string;
  status: string;
  remoteNumber?: string;
  duration?: number;
  protocol?: string;
}

/**
 * Audio Settings
 */
export interface AudioSettings {
  volume: number;
  microphonesMuted: boolean;
}

/**
 * Video Settings
 */
export interface VideoSettings {
  mainVideoSource: string;
  selfViewEnabled: boolean;
}

/**
 * Standby Settings
 */
export interface StandbySettings {
  state: string;
  delay?: number;
}

/**
 * Camera Position
 */
export interface CameraPosition {
  pan?: number;
  tilt?: number;
  zoom?: number;
}

/**
 * Booking Information
 */
export interface BookingInfo {
  id: string;
  title?: string;
  organizer?: string;
  startTime?: string;
  endTime?: string;
}

/**
 * Proximity Status
 */
export interface ProximityStatus {
  enabled: boolean;
  connectedDevices: number;
}

/**
 * System Information
 */
export interface SystemInfo {
  productId?: string;
  displayName?: string;
  softwareVersion?: string;
  serialNumber?: string;
  uptime?: number;
}
