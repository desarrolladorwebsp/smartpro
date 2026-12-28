import "server-only";
import { createGoogleMeetMeeting, deleteGoogleMeetMeeting, googleMeetCalendarConfig, updateGoogleMeetMeeting } from "./google-meet-calendar";
import { googleMeetHost, type MeetingPlatform } from "./meeting-platform";
import { createZoomMeeting, deleteZoomMeeting, updateZoomMeeting, zoomCalendarConfig } from "./zoom-calendar";

export function meetingCalendarConfig(platform: MeetingPlatform, host?: string) {
  if (platform === "meet") {
    const config = googleMeetCalendarConfig();
    return config && (!host || host.toLowerCase() === config.host) ? { platform, ...config } : null;
  }
  const config = zoomCalendarConfig(host);
  return config && config.host !== googleMeetHost ? { platform, ...config } : null;
}
type Config = NonNullable<ReturnType<typeof meetingCalendarConfig>>;
type Input = { id: string; date: string; time: string; title: string; duration: number };

export function existingMeetingCalendarConfig(host: string) {
  return meetingCalendarConfig(host.toLowerCase() === googleMeetHost ? "meet" : "zoom", host);
}

export async function createCalendarMeeting(config: Config, input: Input) {
  if (config.platform === "zoom") return createZoomMeeting(config, input);
  const remote = await createGoogleMeetMeeting(config, input);
  return remote.status === "created" ? { ...remote, zoomId: remote.eventId } : remote;
}

export function updateCalendarMeeting(config: Config, eventId: string, input: Omit<Input, "id">, moved: boolean) {
  if (config.platform === "meet") return updateGoogleMeetMeeting(config, eventId, input);
  return updateZoomMeeting(config, eventId, { title: input.title, duration: input.duration, ...(moved && { date: input.date, time: input.time }) });
}

export function deleteCalendarMeeting(config: Config, eventId: string, joinUrl: string) {
  return config.platform === "meet" ? deleteGoogleMeetMeeting(config, eventId, joinUrl) : deleteZoomMeeting(config, eventId);
}
