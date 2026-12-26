import { test } from "node:test";
import assert from "node:assert/strict";
import { notificationRequest } from "../../examples/pages/notifications/request.mjs";

test("notification writes distinguish creation, replacement and strict future instants", () => {
  const now = Date.parse("2028-02-28T15:00:00Z");
  const args = ["題", "本文", "web", "scheduled", "2028-02-29T00:00:01+09:00"];
  const create = (values) =>
    notificationRequest({ api: "Notifications.createNotification", args: values }, now);
  const request = create(args);
  assert.deepEqual(request, {
    method: "POST",
    path: "/notifications",
    body: {
      title: "題",
      body: "本文",
      channel: "web",
      deliveryTiming: "scheduled",
      publishAt: "2028-02-28T15:00:01.000Z",
    },
  });
  for (const date of [
    "",
    "2028-02-29",
    "2028-02-29T00:00:00+09:00",
    "2028-02-28T14:59:59Z",
    "2029-02-29T00:00:01Z",
    "2028-02-29T00:00:01",
    "2028-02-29T24:00:00Z",
  ])
    assert.throws(() => create(args.with(4, date)), /公開日時/);
  const update = (id) =>
    notificationRequest(
      { api: "Notifications.updateNotificationById", args: [id, ...args.with(3, "now")] },
      now,
    );
  assert.deepEqual(update("A/B"), {
    method: "PUT",
    path: "/notifications/A%2FB",
    body: { title: "題", body: "本文", channel: "web", deliveryTiming: "now" },
  });
  for (const id of ["", ".", "..", " "]) assert.throws(() => update(id));
  for (const bad of [
    args.with(0, " ").slice(),
    args.with(2, "sms"),
    args.with(3, ""),
    args.with(0, "あ".repeat(101)),
    args.with(1, "文".repeat(5001)),
    ["N1", ...args],
  ])
    assert.throws(() => create(bad));
  assert.ok(create(args.with(0, "あ".repeat(100)).with(1, "文".repeat(5000))));
});
