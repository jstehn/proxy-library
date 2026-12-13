import { describe, expect, it } from "vitest";
import type { Fetch } from "@/shared/http";
import type { NotificationMessage } from "../domain/message";
import { httpWebhookNotifier } from "./http-notifier";

const sampleMessage: NotificationMessage = {
  title: "New trade offer from Alice",
  body: "Alice sent you a trade proposal.",
  clickUrl: "https://cards.example.com/trades/7",
  tags: ["handshake"],
};

describe("httpWebhookNotifier", () => {
  it("sends ntfy headers and plain-text body for ntfy and generic URLs", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fakeFetch: Fetch = async (url, init) => {
      calls.push({ url, init });
      return new Response("ok", { status: 200 });
    };

    const notifier = httpWebhookNotifier(fakeFetch);
    const result = await notifier.send("https://ntfy.sh/proxy-library-test", sampleMessage);

    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://ntfy.sh/proxy-library-test");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.headers).toEqual({
      "Content-Type": "text/plain; charset=utf-8",
      Title: "New trade offer from Alice",
      Click: "https://cards.example.com/trades/7",
      Tags: "handshake",
    });
    expect(calls[0]?.init?.body).toBe(
      "Alice sent you a trade proposal.\nhttps://cards.example.com/trades/7",
    );
  });

  it("sends JSON content payload for Discord webhooks", async () => {
    let capturedBody = "";
    const fakeFetch: Fetch = async (_url, init) => {
      capturedBody = String(init?.body ?? "");
      return new Response(null, { status: 204 });
    };

    const notifier = httpWebhookNotifier(fakeFetch);
    const result = await notifier.send(
      "https://discord.com/api/webhooks/12345/secret-token",
      sampleMessage,
    );

    expect(result.ok).toBe(true);
    expect(JSON.parse(capturedBody)).toEqual({
      content:
        "**New trade offer from Alice**\nAlice sent you a trade proposal.\nhttps://cards.example.com/trades/7",
    });
  });

  it("sends JSON text payload for Slack webhooks", async () => {
    let capturedBody = "";
    const fakeFetch: Fetch = async (_url, init) => {
      capturedBody = String(init?.body ?? "");
      return new Response("ok", { status: 200 });
    };

    const notifier = httpWebhookNotifier(fakeFetch);
    const result = await notifier.send(
      "https://hooks.slack.com/services/T000/B000/XXXX",
      sampleMessage,
    );

    expect(result.ok).toBe(true);
    expect(JSON.parse(capturedBody)).toEqual({
      text: "*New trade offer from Alice*\nAlice sent you a trade proposal.\nhttps://cards.example.com/trades/7",
    });
  });

  it("returns NotificationDeliveryFailed on non-2xx responses and network errors", async () => {
    const httpErrorNotifier = httpWebhookNotifier(async () => new Response("bad", { status: 502 }));
    const httpResult = await httpErrorNotifier.send("https://ntfy.sh/test", sampleMessage);
    expect(httpResult).toEqual({
      ok: false,
      error: { kind: "NotificationDeliveryFailed", reason: "webhook responded with HTTP 502" },
    });

    const networkErrorNotifier = httpWebhookNotifier(async () => {
      throw new Error("socket hang up");
    });
    const networkResult = await networkErrorNotifier.send("https://ntfy.sh/test", sampleMessage);
    expect(networkResult).toEqual({
      ok: false,
      error: { kind: "NotificationDeliveryFailed", reason: "socket hang up" },
    });
  });
});
