// Accept only explicit offsets, validate the calendar before Date.parse can normalize it.
function future(value, now) {
  const match =
    typeof value === "string" &&
    /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      value,
    );
  const time = match ? Date.parse(value) : NaN;
  if (
    !Number.isFinite(now) ||
    !Number.isFinite(time) ||
    time <= now ||
    new Date(match[1] + "T00:00:00Z").toISOString().slice(0, 10) !== match[1]
  )
    throw Error("公開日時は現在より後の日時を指定してください");
  return new Date(time).toISOString();
}

export function notificationRequest({ api, args }, now) {
  const create = api === "Notifications.createNotification";
  if (
    (!create && api !== "Notifications.updateNotificationById") ||
    args.length !== (create ? 5 : 6) ||
    !args.every((v) => typeof v === "string")
  )
    throw Error("保存要求が不正です");
  const [title, body, channel, deliveryTiming, date] = args.slice(-5);
  const id = args[0];
  if (!create && (!id.trim() || id === "." || id === "..")) throw Error("更新にはお知らせIDが必要です");
  if (!title.trim() || title.length > 100) throw Error("タイトルは1〜100文字で入力してください");
  if (!body.trim() || body.length > 5000) throw Error("本文は1〜5000文字で入力してください");
  if (!["web", "email", "push"].includes(channel) || !["now", "scheduled"].includes(deliveryTiming))
    throw Error("配信先と公開タイミングを選択してください");
  return {
    method: create ? "POST" : "PUT",
    path: create ? "/notifications" : "/notifications/" + encodeURIComponent(id),
    body: {
      title,
      body,
      channel,
      deliveryTiming,
      ...(deliveryTiming === "scheduled" && { publishAt: future(date, now) }),
    },
  };
}
