export const googleMeetHost = "smartproreuniones@gmail.com";
export type MeetingPlatform = "zoom" | "meet";

export function meetingPlatform(joinUrl?: string | null, host?: string | null): MeetingPlatform {
  if (joinUrl?.startsWith("https://meet.google.com/") || host?.toLowerCase() === googleMeetHost) return "meet";
  return "zoom";
}

export function meetingPlatformLabel(platform: MeetingPlatform): "Zoom" | "Google Meet" {
  return platform === "meet" ? "Google Meet" : "Zoom";
}

export function meetingLinkLabel(joinUrl?: string | null, host?: string | null) {
  return meetingPlatformLabel(meetingPlatform(joinUrl, host));
}
