export function notificationRequest(
  request: { api: string; args: unknown[] },
  now: number,
): {
  method: "POST" | "PUT";
  path: string;
  body: {
    title: string;
    body: string;
    channel: string;
    deliveryTiming: "now" | "scheduled";
    publishAt?: string;
  };
};
