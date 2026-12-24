const crypto = require("crypto");

const SHEETS_API_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets";

const VALID_SYSTEMS = new Set(["BSSC", "SD-WAN", "Microwave", "Dispatcher"]);
const VALID_STATUSES = new Set(["online", "warning", "down"]);

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function getRequiredEnv(name) {
  const value = process.env[name];
  if (!value || !String(value).trim()) {
    throw new Error(`Missing environment variable: ${name}`);
  }
  return String(value).trim();
}

function normalizePrivateKey(rawKey) {
  return rawKey.replace(/\\n/g, "\n");
}

async function getAccessToken() {
  const email = getRequiredEnv("GOOGLE_SERVICE_ACCOUNT_EMAIL");
  const privateKey = normalizePrivateKey(getRequiredEnv("GOOGLE_PRIVATE_KEY"));

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(JSON.stringify({
    iss: email,
    scope: SCOPE,
    aud: OAUTH_TOKEN_URL,
    exp: now + 3600,
    iat: now
  }));
  const signingInput = `${header}.${claim}`;

  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = signer
    .sign(privateKey)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  const assertion = `${signingInput}.${signature}`;
  const response = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || "Failed to authenticate with Google OAuth");
  }
  return data.access_token;
}

function verifyPassword(req) {
  const expected = process.env.ENTRY_PASSWORD;
  if (!expected) return true;
  const provided = String(req.headers["x-entry-password"] || req.body?.password || "");
  const a = Buffer.from(provided);
  const b = Buffer.from(String(expected));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function sheetsRequest(path, accessToken, options = {}) {
  const response = await fetch(`${SHEETS_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error?.message || `Google Sheets API error (${response.status})`);
  }
  return data;
}

function sanitizeCell(value) {
  const str = String(value ?? "").trim();
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function validateEventLogPayload(payload) {
  const system = String(payload.system || "").trim();
  const date = String(payload.date || "").trim();
  const availability = Number(payload.availability);
  const downtime = Number(payload.downtime);
  const note = sanitizeCell(payload.note || "");

  if (!VALID_SYSTEMS.has(system)) throw new Error("ระบบไม่ถูกต้อง");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("รูปแบบวันที่ต้องเป็น YYYY-MM-DD");
  if (!Number.isFinite(availability) || availability < 0 || availability > 100) {
    throw new Error("ค่า Online (%) ต้องอยู่ระหว่าง 0 ถึง 100");
  }
  if (!Number.isFinite(downtime) || downtime < 0) {
    throw new Error("ค่า Downtime (นาที) ต้องไม่ติดลบ");
  }

  return [system, date, availability, downtime, note];
}

function validateOverviewPayload(payload) {
  const code = sanitizeCell(payload.code || "");
  const name = sanitizeCell(payload.name || "");
  const status = String(payload.status || "online").trim().toLowerCase();
  const alarmCount = Number(payload.alarmCount ?? 0);
  const checked = sanitizeCell(payload.checked || "");
  const note = sanitizeCell(payload.note || "");

  if (!code) throw new Error("กรุณาระบุรหัสสถานี/ระบบ");
  if (!VALID_STATUSES.has(status)) throw new Error("สถานะไม่ถูกต้อง");
  if (!Number.isFinite(alarmCount) || alarmCount < 0) throw new Error("จำนวน Alarm ต้องไม่ติดลบ");

  return [code, name, status, alarmCount, checked, note, new Date().toISOString()];
}

function validateFixedStationPayload(payload) {
  const province = sanitizeCell(payload.province || "");
  const code = sanitizeCell(payload.code || "");
  const name = sanitizeCell(payload.name || "");
  const status = String(payload.status || "online").trim().toLowerCase();
  const detail = sanitizeCell(payload.detail || "");

  if (!province || !name) throw new Error("กรุณาระบุจังหวัดและชื่อสถานี Fixed Station");
  if (!VALID_STATUSES.has(status)) throw new Error("สถานะไม่ถูกต้อง");

  return [province, code, name, status, detail, new Date().toISOString()];
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") {
    return JSON.parse(req.body);
  }
  return req.body;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  try {
    const sheetId = getRequiredEnv("GOOGLE_SHEET_ID");

    if (req.method === "GET") {
      const action = String(req.query?.action || "status");
      const accessToken = await getAccessToken();

      if (action === "status") {
        const meta = await sheetsRequest(
          `/${encodeURIComponent(sheetId)}?fields=properties.title,sheets.properties.title`,
          accessToken
        );
        const passwordRequired = Boolean(process.env.ENTRY_PASSWORD);
        return res.status(200).json({
          ok: true,
          title: meta.properties?.title || "",
          sheetUrl: passwordRequired ? "" : `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit`,
          sheets: (meta.sheets || []).map((s) => s.properties?.title).filter(Boolean),
          passwordRequired
        });
      }

      if (action === "dashboard") {
        const meta = await sheetsRequest(
          `/${encodeURIComponent(sheetId)}?fields=properties.title,sheets.properties.title`,
          accessToken
        );
        const sheetTitles = new Set((meta.sheets || []).map((s) => s.properties?.title).filter(Boolean));
        const ranges = [];
        if (sheetTitles.has("Overview")) ranges.push("'Overview'!A1:Y30");
        if (sheetTitles.has("Event Log")) ranges.push("'Event Log'!A1:E2000");
        if (sheetTitles.has("Fixed Station")) ranges.push("'Fixed Station'!A1:F300");

        let valueRanges = [];
        if (ranges.length) {
          const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join("&");
          const batch = await sheetsRequest(
            `/${encodeURIComponent(sheetId)}/values:batchGet?${query}&valueRenderOption=UNFORMATTED_VALUE`,
            accessToken
          );
          valueRanges = batch.valueRanges || [];
        }

        const getValuesBySheet = (sheetName) => {
          const match = valueRanges.find((vr) => String(vr.range || "").replace(/^'|'$/g, "").startsWith(sheetName));
          return match?.values || [];
        };

        const passwordRequired = Boolean(process.env.ENTRY_PASSWORD);
        return res.status(200).json({
          ok: true,
          title: meta.properties?.title || "",
          sheetUrl: passwordRequired ? "" : `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit`,
          fetchedAt: new Date().toISOString(),
          passwordRequired,
          sheets: [...sheetTitles],
          overview: getValuesBySheet("Overview"),
          eventLog: getValuesBySheet("Event Log"),
          fixedStation: getValuesBySheet("Fixed Station")
        });
      }

      if (action === "read") {
        const range = String(req.query?.range || "Event Log!A1:E200");
        const data = await sheetsRequest(
          `/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(range)}`,
          accessToken
        );
        return res.status(200).json({ ok: true, range: data.range, values: data.values || [] });
      }

      return res.status(400).json({ ok: false, error: "Unsupported action" });
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      if (!verifyPassword(req)) {
        return res.status(401).json({ ok: false, error: "รหัสผ่านไม่ถูกต้อง" });
      }

      if (String(body.action || "").trim() === "unlock-sheet") {
        return res.status(200).json({
          ok: true,
          sheetUrl: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit`
        });
      }

      const type = String(body.type || "").trim();
      let targetSheet = "";
      let rowValues = [];

      if (type === "event-log") {
        targetSheet = "'Event Log'!A:E";
        rowValues = validateEventLogPayload(body.data || {});
      } else if (type === "overview") {
        targetSheet = "'Overview_Log'!A:G";
        rowValues = validateOverviewPayload(body.data || {});
      } else if (type === "fixed-station") {
        targetSheet = "'Fixed_Station_Log'!A:F";
        rowValues = validateFixedStationPayload(body.data || {});
      } else {
        return res.status(400).json({ ok: false, error: "ประเภทรายการไม่ถูกต้อง" });
      }

      const accessToken = await getAccessToken();
      const result = await sheetsRequest(
        `/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(targetSheet)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
        accessToken,
        {
          method: "POST",
          body: JSON.stringify({ values: [rowValues] })
        }
      );

      return res.status(200).json({
        ok: true,
        updatedRange: result.updates?.updatedRange || targetSheet,
        updatedRows: result.updates?.updatedRows || 1
      });
    }

    return res.status(405).json({ ok: false, error: "Method not allowed" });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      error: error.message || "เกิดข้อผิดพลาดในการเชื่อมต่อ Google Sheets"
    });
  }
};
