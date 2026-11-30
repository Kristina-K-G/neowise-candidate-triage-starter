import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { classify } from "./mock-ai.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));
const allowedTopics = new Set(["delivery", "pricing", "other"]);
const modelTimeoutMs = 300;

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

const manualReview = { status: "manual_review", topic: null, draft: null };

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

function parseInput(raw) {
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const { text } = payload;
  if (typeof text !== "string" || text.trim() === "") return null;
  return text;
}

function parseModel(raw) {
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const { topic, draft } = payload;
  if (!allowedTopics.has(topic)) return null;
  if (typeof draft !== "string" || draft.trim() === "") return null;
  return { status: "ready", topic, draft };
}

async function classifyWithinLimit(text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), modelTimeoutMs);
  try {
    return await classify(text, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function handleTriage(request, response) {
  const text = parseInput(await readBody(request));
  if (text === null) {
    json(response, 400, { status: "invalid_input" });
    return;
  }

  try {
    const ready = parseModel(await classifyWithinLimit(text));
    json(response, 200, ready ?? manualReview);
  } catch {
    json(response, 200, manualReview);
  }
}

export function createApp() {
  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    if (request.method !== "POST" || request.url !== "/api/triage") {
      json(response, 404, { status: "not_found" });
      return;
    }
    try {
      await handleTriage(request, response);
    } catch {
      if (!response.headersSent) json(response, 500, { status: "server_error" });
    }
  });
}

const launchedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (launchedDirectly) {
  createApp().listen(Number(process.env.PORT || 3000), "127.0.0.1");
}
