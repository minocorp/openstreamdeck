import { describe, expect, test } from "vitest";
import { ApiError, describe as describeError, parseSseEvents } from "@/lib/api";
import { t } from "@/lib/i18n";

describe("api", () => {
  test("parses multi-event SSE chunks and preserves incomplete remainder", () => {
    const chunk =
      'data: {"type":"active_profile_changed","profile_id":"p2"}\n\n' +
      'data: {"type":"update_available","version":"0.4.0"}\n\n' +
      'data: {"type":"button_pressed","button_id":"b1"';
    const parsed = parseSseEvents(chunk);
    expect(parsed.events).toEqual([
      { type: "active_profile_changed", profile_id: "p2" },
      { type: "update_available", version: "0.4.0" },
    ]);
    expect(parsed.remainder).toBe('data: {"type":"button_pressed","button_id":"b1"');

    const next = parseSseEvents(parsed.remainder + ',"ok":true}\n\n');
    expect(next.events).toEqual([{ type: "button_pressed", button_id: "b1", ok: true }]);
    expect(next.remainder).toBe("");
  });

  test("ignores malformed SSE data lines without dropping valid events", () => {
    const chunk =
      "event: heartbeat\n: comment\n\n" +
      "data: {not-json}\n\n" +
      'data: {"type":"settings_changed","opens_at_login":true,"can_post_events":true}\n\n';
    const parsed = parseSseEvents(chunk);
    expect(parsed.events).toEqual([{ type: "settings_changed", opens_at_login: true, can_post_events: true }]);
    expect(parsed.remainder).toBe("");
  });

  test("describes HTTP errors cleanly", () => {
    expect(describeError(new ApiError(0, "network"))).toBe(t.offline);
    expect(describeError(new ApiError(422, "bad hotkey"))).toBe(t.notSaved("bad hotkey"));
    expect(describeError(new ApiError(501, "unsupported"))).toBe(t.pickUnavailable);
    expect(describeError(new ApiError(503, "port unavailable"))).toBe("port unavailable");
  });
});
