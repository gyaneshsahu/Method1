import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadEnv } from "./src/env.js";
import { checkYouTubeByVideoId, checkYouTubeUrl } from "./src/pipeline.js";
import { checkScreenshot } from "./src/screenshotPipeline.js";

loadEnv();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "public");
const port = Number(process.env.PORT || 3000);

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml"
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(text)
  });
  res.end(text);
}

async function readJsonBody(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1_000_000) {
      throw new Error("Request body is too large.");
    }
  }

  if (!body.trim()) {
    return {};
  }

  return JSON.parse(body);
}

async function readRawBody(req, maxBytes = 8_000_000) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error("Uploaded file is too large.");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parseMultipartBody(buffer, contentType) {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) {
    throw new Error("Missing multipart boundary.");
  }

  const boundary = `--${boundaryMatch[1] || boundaryMatch[2]}`;
  const body = buffer.toString("latin1");
  const fields = {};
  const files = [];

  for (const rawPart of body.split(boundary)) {
    const part = rawPart.replace(/^\r\n/, "").replace(/\r\n$/, "");
    if (!part || part === "--") {
      continue;
    }

    const headerEnd = part.indexOf("\r\n\r\n");
    if (headerEnd === -1) {
      continue;
    }

    const headerText = part.slice(0, headerEnd);
    let content = part.slice(headerEnd + 4);
    if (content.endsWith("\r\n--")) {
      content = content.slice(0, -4);
    }
    if (content.endsWith("\r\n")) {
      content = content.slice(0, -2);
    }

    const disposition = headerText.match(/content-disposition:\s*form-data;([^\r\n]+)/i)?.[1] || "";
    const name = disposition.match(/name="([^"]+)"/i)?.[1] || "";
    const filename = disposition.match(/filename="([^"]*)"/i)?.[1] || "";
    const mimeType =
      headerText.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim() || "application/octet-stream";

    if (!name) {
      continue;
    }

    if (filename) {
      files.push({
        name,
        filename,
        mimeType,
        buffer: Buffer.from(content, "latin1")
      });
    } else {
      fields[name] = Buffer.from(content, "latin1").toString("utf8").trim();
    }
  }

  return { fields, files };
}

async function serveStatic(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname;
  const normalizedPath = path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(publicDir, normalizedPath);

  if (!filePath.startsWith(publicDir)) {
    sendText(res, 403, "Forbidden");
    return;
  }

  try {
    const data = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": contentTypes[ext] || "application/octet-stream",
      "Content-Length": data.length
    });
    res.end(data);
  } catch {
    sendText(res, 404, "Not found");
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET") {
      await serveStatic(req, res);
      return;
    }

    if (req.method === "POST" && req.url === "/api/check-youtube") {
      const body = await readJsonBody(req);
      const result = await checkYouTubeUrl(body.url, { mode: body.mode });
      sendJson(res, 200, result);
      return;
    }

    if (req.method === "POST" && req.url === "/api/check-youtube-id") {
      const body = await readJsonBody(req);
      console.log(`[Method 2] selected videoId: ${body.videoId || ""}`);
      console.log(`[Method 2] Method 1 started for selected videoId: ${body.videoId || ""}`);
      try {
        const result = await checkYouTubeByVideoId(body.videoId, { mode: body.mode });
        console.log(`[Method 2] Method 1 completed for selected videoId: ${body.videoId || ""}`);
        sendJson(res, 200, result);
      } catch (error) {
        console.error(
          `[Method 2] Method 1 failed for selected videoId: ${body.videoId || ""} - ${
            error.publicMessage || error.message
          }`
        );
        throw error;
      }
      return;
    }

    if (req.method === "POST" && req.url === "/api/check-screenshot") {
      const contentType = req.headers["content-type"] || "";
      if (!contentType.includes("multipart/form-data")) {
        sendJson(res, 400, { error: { message: "Please upload a screenshot image." } });
        return;
      }

      const body = await readRawBody(req);
      const { fields, files } = parseMultipartBody(body, contentType);
      const imageFile = files.find((file) => file.name === "screenshot") || files[0];
      if (!imageFile || !imageFile.mimeType.startsWith("image/")) {
        sendJson(res, 400, { error: { message: "Please upload a screenshot image." } });
        return;
      }

      const result = await checkScreenshot(
        {
          mimeType: imageFile.mimeType,
          base64: imageFile.buffer.toString("base64"),
          byteLength: imageFile.buffer.length
        },
        { mode: fields.mode }
      );
      sendJson(res, 200, result);
      return;
    }

    sendJson(res, 404, { error: { message: "Route not found." } });
  } catch (error) {
    const statusCode = error.statusCode || 500;
    sendJson(res, statusCode, {
      error: {
        message: error.publicMessage || error.message || "Something went wrong."
      }
    });
  }
});

server.listen(port, () => {
  console.log(`Exeon YouTube Link Check running at http://localhost:${port}`);
});
