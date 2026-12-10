import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!JWT_SECRET || JWT_SECRET.length < 32) throw new Error("Set JWT_SECRET to a random secret of at least 32 characters.");
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your environment.");
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());
app.use(rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false }));
app.use(express.static(path.join(__dirname, "public")));

function auth(req, res, next) {
  const token = req.cookies.tradex_session;
  if (!token) return res.status(401).json({ error: "Sign in required" });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { return res.status(401).json({ error: "Session expired" }); }
}
function admin(req, res, next) { if (req.user?.role !== "admin") return res.status(403).json({ error: "Admin access required" }); next(); }
function publicUser(u) { return { id: u.id, email: u.email, role: u.role }; }
function fail(res, error) { console.error(error); return res.status(500).json({ error: "A server error occurred. Check server logs." }); }

app.get("/api/health", async (_req, res) => {
  const { error } = await supabase.from("settings").select("key").limit(1);
  if (error) return res.status(503).json({ ok: false, service: "TradeX API", database: "unavailable" });
  res.json({ ok: true, service: "TradeX API", database: "connected", marketData: "not_configured" });
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || password.length < 10)
      return res.status(400).json({ error: "Enter a valid email and password of at least 10 characters" });
    const password_hash = await bcrypt.hash(password, 12);
    const { data, error } = await supabase.from("users").insert({ email, password_hash, role: "user" }).select("id,email,role").single();
    if (error?.code === "23505") return res.status(409).json({ error: "Email already registered" });
    if (error) return fail(res, error);
    res.status(201).json({ user: publicUser(data), message: "Account created. Payment and paid access are not enabled in this starter." });
  } catch (e) { return fail(res, e); }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const { data: u, error } = await supabase.from("users").select("id,email,password_hash,role").eq("email", email).maybeSingle();
    if (error) return fail(res, error);
    if (!u || !(await bcrypt.compare(password, u.password_hash))) return res.status(401).json({ error: "Invalid email or password" });
    const token = jwt.sign({ id: u.id, email: u.email, role: u.role }, JWT_SECRET, { expiresIn: "8h" });
    res.cookie("tradex_session", token, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: 8 * 60 * 60 * 1000 });
    res.json({ user: publicUser(u) });
  } catch (e) { return fail(res, e); }
});
app.post("/api/auth/logout", (_req, res) => {
  res.clearCookie("tradex_session", { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production" });
  res.json({ ok: true });
});
app.get("/api/me", auth, (req, res) => res.json({ user: req.user }));

app.get("/api/settings/pricing", async (_req, res) => {
  try {
    const { data, error } = await supabase.from("settings").select("key,value").in("key", ["subscription_price", "subscription_cycle"]);
    if (error) return fail(res, error);
    const values = Object.fromEntries((data || []).map(x => [x.key, x.value]));
    res.json({ amountPaise: Number(values.subscription_price ?? 29900), cycle: values.subscription_cycle ?? "month", currency: "INR" });
  } catch (e) { return fail(res, e); }
});
app.put("/api/admin/pricing", auth, admin, async (req, res) => {
  try {
    const amount = Number(req.body.amountPaise), cycle = req.body.cycle;
    if (!Number.isInteger(amount) || amount < 0 || amount > 100000000 || !["month", "year"].includes(cycle)) return res.status(400).json({ error: "Invalid price or billing cycle" });
    const rows = [{ key: "subscription_price", value: String(amount) }, { key: "subscription_cycle", value: cycle }];
    const { error } = await supabase.from("settings").upsert(rows, { onConflict: "key" });
    if (error) return fail(res, error);
    res.json({ ok: true, amountPaise: amount, cycle });
  } catch (e) { return fail(res, e); }
});
app.get("/api/signals", async (_req, res) => {
  try {
    const { data, error } = await supabase.from("signals").select("id,symbol,side,interval,entry,stop,target,status,created_at,source").eq("status", "approved").order("created_at", { ascending: false }).limit(100);
    if (error) return fail(res, error);
    res.json({ signals: data || [], notice: "Only validated signals should be published. No live signal provider is connected." });
  } catch (e) { return fail(res, e); }
});
app.post("/api/admin/signals", auth, admin, async (req, res) => {
  try {
    const { symbol, side, interval, entry, stop, target, status = "review" } = req.body;
    if (!/^[A-Z0-9.&_-]{1,20}$/.test(String(symbol || "")) || !["BUY", "SELL", "WAIT"].includes(side) || !["1m", "5m", "15m", "1d"].includes(interval) || !["review", "approved"].includes(status)) return res.status(400).json({ error: "Invalid signal fields" });
    const { data, error } = await supabase.from("signals").insert({ symbol, side, interval, entry: Number.isFinite(entry) ? entry : null, stop: Number.isFinite(stop) ? stop : null, target: Number.isFinite(target) ? target : null, status, source: "admin-reviewed" }).select("id").single();
    if (error) return fail(res, error);
    res.status(201).json({ id: data.id });
  } catch (e) { return fail(res, e); }
});

// Create the first admin exactly once. Remove ADMIN_SETUP_KEY after successful setup.
app.post("/api/setup/first-admin", async (req, res) => {
  try {
    const setupKey = process.env.ADMIN_SETUP_KEY;
    if (!setupKey || req.header("x-setup-key") !== setupKey) return res.status(403).json({ error: "Setup key required" });
    const { count, error: countError } = await supabase.from("users").select("id", { count: "exact", head: true }).eq("role", "admin");
    if (countError) return fail(res, countError);
    if (count > 0) return res.status(410).json({ error: "Admin already exists" });
    const email = String(req.body.email || "").trim().toLowerCase(), password = String(req.body.password || "");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || password.length < 14) return res.status(400).json({ error: "Valid email and password of at least 14 characters required" });
    const password_hash = await bcrypt.hash(password, 12);
    const { error } = await supabase.from("users").insert({ email, password_hash, role: "admin" });
    if (error?.code === "23505") return res.status(409).json({ error: "Email already registered" });
    if (error) return fail(res, error);
    res.status(201).json({ ok: true, message: "Admin created. Remove ADMIN_SETUP_KEY from environment now." });
  } catch (e) { return fail(res, e); }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, () => console.log(`TradeX running on port ${PORT}`));
