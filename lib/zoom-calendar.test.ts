import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createZoomMeeting, updateZoomMeeting } from "./zoom-calendar";

const config = { host: "qa@example.invalid", accountId: "qa", clientId: "qa", clientSecret: "qa" };
const input = { title: "Prueba", date: "2030-06-10", time: "09:30", duration: 30 };
const settings = { use_pmi: false, waiting_room: false, join_before_host: true, jbh_time: 5 };
const joinUrl = "https://us02web.zoom.us/j/12345678901?pwd=prueba";
const meeting = { id: 12345678901, type: 2, settings, join_url: joinUrl, start_url: "https://zoom.us/s/12345678901?zak=privado" };

function mockZoom(t: TestContext, result: object, deletion = 204) {
  const calls: { method: string; url: string; body: string }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL, init: RequestInit) => {
    if (String(url) === "https://zoom.us/oauth/token") return Response.json({ access_token: "mock" });
    calls.push({ method: String(init.method), url: String(url), body: String(init.body) });
    if (init.method === "DELETE") return new Response(null, { status: deletion });
    if (init.method === "PATCH") return new Response(null, { status: 204 });
    return Response.json(result, { status: 201 });
  });
  return calls;
}

test("Zoom crea reuniones independientes con código nuevo e ingreso cinco minutos antes", async (t) => {
  const calls = mockZoom(t, meeting);
  const result = await createZoomMeeting(config, input);
  assert.equal(result.status, "created");
  assert.equal(result.joinUrl, joinUrl);
  assert.match(result.accessNotice, /pueden entrar sin anfitrión desde 5 minutos/);
  await createZoomMeeting(config, input);
  const [first, second] = calls.map(call => JSON.parse(call.body));
  assert.deepEqual(first.settings, settings);
  assert.equal(first.type, 2);
  assert.equal(first.start_time, "2030-06-10T09:30:00");
  assert.equal(first.timezone, "America/Santiago");
  assert.match(first.password, /^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[!@#]).{10}$/);
  assert.notEqual(first.password, second.password);
  assert.ok(!JSON.stringify(result).includes(first.password));
  assert.ok(!JSON.stringify(result).includes("privado"));
});

test("Zoom permite entrar en cualquier momento si devuelve cero minutos", async (t) => {
  mockZoom(t, { ...meeting, settings: { ...settings, jbh_time: 0, meeting_authentication: false } });
  const result = await createZoomMeeting(config, input);
  assert.equal(result.status, "created");
  assert.match(result.accessNotice, /sin anfitrión en cualquier momento/);
  assert.doesNotMatch(result.accessNotice, /5 minutos|no confirmó/);
});

test("Si Zoom exige autenticación no recomienda ingresar como invitado", async (t) => {
  mockZoom(t, { ...meeting, settings: { ...settings, jbh_time: 10, meeting_authentication: true } });
  const result = await createZoomMeeting(config, input);
  assert.equal(result.status, "created");
  assert.match(result.accessNotice, /10 minutos antes.*exige iniciar sesión/);
  assert.doesNotMatch(result.accessNotice, /como invitado/);
});

for (const applied of [{ ...settings, waiting_room: true }, { ...settings, join_before_host: false },
  { ...settings, use_pmi: true }, undefined]) {
  test("Avisa si Zoom no confirma el acceso solicitado " + JSON.stringify(applied), async (t) => {
    mockZoom(t, { ...meeting, settings: applied });
    const result = await createZoomMeeting(config, input);
    assert.equal(result.status, "created");
    assert.match(result.accessNotice, /no confirmó/);
  });
}

test("No comparte enlaces sin código y revierte solo la reserva recién creada", async (t) => {
  const calls = mockZoom(t, { ...meeting, join_url: joinUrl.split("?")[0] });
  assert.equal((await createZoomMeeting(config, input)).status, "rejected");
  assert.deepEqual(calls.map(c => c.method), ["POST", "DELETE"]);
  assert.equal(new URL(calls[1].url).pathname, "/v2/meetings/12345678901");
});

test("Una reversión fallida no se interpreta como rechazo ni se vuelve a agendar", async (t) => {
  const calls = mockZoom(t, { ...meeting, join_url: joinUrl.split("?")[0] }, 403);
  assert.equal((await createZoomMeeting(config, input)).status, "incomplete");
  assert.equal(calls.length, 2);
});

test("Nunca comparte ni elimina una reunión a partir de un enlace de anfitrión", async (t) => {
  const calls = mockZoom(t, { ...meeting, join_url: meeting.start_url });
  assert.equal((await createZoomMeeting(config, input)).status, "unknown");
  assert.equal(calls.length, 1);
});

test("Reprogramar conserva el enlace, el código y las reglas de acceso existentes", async (t) => {
  const calls = mockZoom(t, {});
  assert.deepEqual(await updateZoomMeeting(config, String(meeting.id), input), {});
  assert.equal(calls[0].method, "PATCH");
  const body = JSON.parse(calls[0].body);
  assert.ok(!("password" in body || "settings" in body));
});
