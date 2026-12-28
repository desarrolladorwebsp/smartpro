import assert from "node:assert/strict";
import test from "node:test";
import { createGoogleMeetMeeting, deleteGoogleMeetMeeting, updateGoogleMeetMeeting } from "./google-meet-calendar";

const config = { host: "smartproreuniones@gmail.com", clientId: "test", clientSecret: "test", refreshToken: "test" };
const input = { id: "018aa111-1234-4567-a123-0123456789ab", date: "2030-06-10", time: "09:30", title: "Prueba", duration: 30 };
const id = input.id.replaceAll("-", "");
const joinUrl = "https://meet.google.com/abc-defg-hij";
const space = { name: "spaces/ABC123", meetingUri: joinUrl, config: { accessType: "OPEN" } };
const event = { id, organizer: { email: config.host }, hangoutLink: joinUrl };

test("agendar genera una conferencia única de Calendar y confirma acceso abierto antes de entregar enlace", async t => {
  const requests: { url: string; method: string; body?: Record<string, unknown> }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("oauth2.googleapis.com")) return Response.json({ access_token: "test" });
    requests.push({ url, method: String(init.method), body: init.body ? JSON.parse(String(init.body)) : undefined });
    if (url.includes("calendar/v3")) return Response.json(event);
    return Response.json(space);
  });
  const result = await createGoogleMeetMeeting(config, input);
  assert.equal(result.status, "created");
  assert.equal(result.joinUrl, joinUrl);
  assert.equal(requests[0].body?.id, id);
  assert.equal(requests[0].url.includes("sendUpdates=none"), true);
  assert.deepEqual(requests[0].body?.start, { dateTime: "2030-06-10T09:30:00", timeZone: "America/Santiago" });
  assert.deepEqual(requests[2].body, { config: { accessType: "OPEN" } });
});

test("si no se confirma acceso abierto no se entrega el enlace", async t => {
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("oauth2.googleapis.com")) return Response.json({ access_token: "test" });
    if (url.includes("calendar/v3")) return Response.json(event);
    return Response.json(init.method === "PATCH" ? { ...space, config: { accessType: "TRUSTED" } } : space);
  });
  const result = await createGoogleMeetMeeting(config, input);
  assert.equal(result.status, "incomplete");
  assert.equal("joinUrl" in result, false);
});

test("editar no reemplaza la conferencia y cancelar retira acceso abierto primero", async t => {
  const calls: { url: string; method: string; body?: Record<string, unknown> }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("oauth2.googleapis.com")) return Response.json({ access_token: "test" });
    calls.push({ url, method: String(init.method), body: init.body ? JSON.parse(String(init.body)) : undefined });
    if (url.includes("calendar/v3")) return new Response(null, { status: 204 });
    return Response.json({ ...space, config: { accessType: "TRUSTED" } });
  });
  assert.deepEqual(await updateGoogleMeetMeeting(config, id, input), {});
  assert.equal("conferenceData" in calls[0].body!, false);
  assert.deepEqual(await deleteGoogleMeetMeeting(config, id, joinUrl), {});
  assert.equal(calls[2].method, "PATCH");
  assert.deepEqual(calls[2].body, { config: { accessType: "TRUSTED" } });
  assert.equal(calls[3].method, "DELETE");
});
