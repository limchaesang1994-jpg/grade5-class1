import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDailyQuestion } from "@/lib/dailyQuestions";
import { generateAvatarUrl } from "@/lib/avatars";

export const dynamic = "force-dynamic";

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

function getServiceAccount(): ServiceAccount | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Partial<ServiceAccount>;
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        return {
          project_id: parsed.project_id,
          client_email: parsed.client_email,
          private_key: parsed.private_key.replace(/\\n/g, "\n"),
        };
      }
    } catch {
      return null;
    }
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (projectId && clientEmail && privateKey) {
    return { project_id: projectId, client_email: clientEmail, private_key: privateKey };
  }

  return null;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function getGoogleAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/datastore",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  );

  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(sa.private_key));
  const assertion = `${signingInput}.${signature}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`OAuth token request failed (${tokenRes.status}): ${errText}`);
  }

  const tokenData = (await tokenRes.json()) as { access_token: string };
  return tokenData.access_token;
}

async function runDailyQuestionCron(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const authHeader = req.headers.get("authorization");
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const sa = getServiceAccount();
  if (!sa) {
    return NextResponse.json(
      {
        error:
          "Missing Firebase Admin credentials. Set FIREBASE_SERVICE_ACCOUNT_KEY (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY).",
      },
      { status: 500 }
    );
  }

  const { dateKey, index, question } = getDailyQuestion();
  const docId = `daily-${dateKey}`;
  const avatarUrl = generateAvatarUrl("💡", "fef08a");
  const text = `💡 오늘의 질문 #${index + 1}\n${question}`;

  try {
    const accessToken = await getGoogleAccessToken(sa);
    const firestoreUrl =
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}` +
      `/databases/(default)/documents/chats/${encodeURIComponent(docId)}` +
      `?currentDocument.exists=false`;

    const res = await fetch(firestoreUrl, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: {
          text: { stringValue: text },
          userId: { stringValue: "daily-question-bot" },
          userName: { stringValue: "오늘의 질문" },
          userPhoto: { stringValue: avatarUrl },
          avatar: { stringValue: avatarUrl },
          createdAt: { timestampValue: new Date().toISOString() },
          isDailyQuestion: { booleanValue: true },
          dailyQuestionDateKey: { stringValue: dateKey },
          dailyQuestionIndex: { integerValue: String(index) },
        },
      }),
    });

    if (res.status === 409) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "already-posted",
        dateKey,
        docId,
      });
    }

    // Firestore returns 400 FAILED_PRECONDITION if currentDocument.exists=false fails
    if (!res.ok) {
      const errText = await res.text();
      if (res.status === 400 && errText.includes("ALREADY_EXISTS")) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          reason: "already-posted",
          dateKey,
          docId,
        });
      }
      if (errText.includes("Document already exists") || errText.includes("FAILED_PRECONDITION")) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          reason: "already-posted",
          dateKey,
          docId,
        });
      }
      return NextResponse.json(
        { ok: false, error: `Firestore write failed (${res.status}): ${errText}` },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      skipped: false,
      dateKey,
      index,
      docId,
      question,
    });
  } catch (error) {
    console.error("Daily question cron error:", error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return runDailyQuestionCron(req);
}

export async function POST(req: NextRequest) {
  return runDailyQuestionCron(req);
}
