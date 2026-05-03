const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Razorpay = require("razorpay");
const db = require("./db");
const mailer = require("./mailer");
const { auth } = require("./auth");

const app = express();
app.use(cors());
app.use(express.json());

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET
});

/* ---------- AUTH ---------- */
app.post("/auth/login", async (req, res) => {
  const { email, password } = req.body;
  const { rows } = await db.query(
    "SELECT * FROM users WHERE email=$1",
    [email]
  );
  if (!rows[0] || !bcrypt.compareSync(password, rows[0].password))
    return res.status(401).json({ error: "Invalid" });

  const token = jwt.sign(
    { id: rows[0].id, role: rows[0].role },
    process.env.JWT_SECRET
  );
  res.json({ token, role: rows[0].role });
});

/* ---------- EVENTS ---------- */
app.get("/events", async (req, res) => {
  const { rows } = await db.query(
    "SELECT * FROM events WHERE approved=true"
  );
  res.json(rows);
});

app.get("/events/:id", async (req, res) => {
  const { rows } = await db.query(
    "SELECT * FROM events WHERE id=$1",
    [req.params.id]
  );
  res.json(rows[0]);
});

app.post("/events", auth("organizer"), async (req, res) => {
  const e = req.body;
  await db.query(
    `INSERT INTO events
    (title_ka,title_en,city,price,description,organizer_id)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [e.title_ka, e.title_en, e.city, e.price, e.description, req.user.id]
  );
  res.json({ success: true });
});

/* ---------- ADMIN ---------- */
app.get("/admin/events", auth("admin"), async (req, res) => {
  const { rows } = await db.query("SELECT * FROM events");
  res.json(rows);
});

app.post("/admin/approve/:id", auth("admin"), async (req, res) => {
  await db.query("UPDATE events SET approved=true WHERE id=$1", [
    req.params.id
  ]);
  res.json({ success: true });
});

/* ---------- PAYMENT ---------- */
app.get("/payment/key", (req, res) =>
  res.json({ key: process.env.RAZORPAY_KEY_ID })
);

app.post("/payment/order", async (req, res) => {
  const order = await razorpay.orders.create({
    amount: req.body.amount * 100,
    currency: "INR"
  });
  res.json(order);
});

/* ---------- BOOKING ---------- */
app.post("/book", async (req, res) => {
  const b = req.body;
  await db.query(
    "INSERT INTO bookings(event_id,email) VALUES($1,$2)",
    [b.event_id, b.email]
  );

  await mailer.sendMail({
    to: b.email,
    subject: "Event Booking Confirmed",
    text: "Your booking is confirmed."
  });

  res.json({ success: true });
});


/* ---------- COMMUNITY HELP (Public Utility Project) ---------- */
async function ensureCommunityTables() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS community_requests (
      id SERIAL PRIMARY KEY,
      title VARCHAR(140) NOT NULL,
      description TEXT NOT NULL,
      city VARCHAR(100) NOT NULL,
      contact_email VARCHAR(180) NOT NULL,
      help_type VARCHAR(50) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'open',
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS community_volunteers (
      id SERIAL PRIMARY KEY,
      request_id INT REFERENCES community_requests(id) ON DELETE CASCADE,
      volunteer_name VARCHAR(120) NOT NULL,
      volunteer_email VARCHAR(180) NOT NULL,
      message TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
}

ensureCommunityTables().catch((err) => {
  console.error('Failed to prepare community tables:', err.message);
});

app.get('/community/requests', async (req, res) => {
  const { city, help_type, status } = req.query;
  const conditions = [];
  const values = [];

  if (city) {
    values.push(city);
    conditions.push(`city=$${values.length}`);
  }

  if (help_type) {
    values.push(help_type);
    conditions.push(`help_type=$${values.length}`);
  }

  if (status) {
    values.push(status);
    conditions.push(`status=$${values.length}`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const { rows } = await db.query(
    `SELECT * FROM community_requests ${whereClause} ORDER BY created_at DESC`,
    values
  );

  res.json(rows);
});

app.post('/community/requests', async (req, res) => {
  const { title, description, city, contact_email, help_type } = req.body;

  if (!title || !description || !city || !contact_email || !help_type) {
    return res.status(400).json({
      error: 'title, description, city, contact_email and help_type are required'
    });
  }

  const { rows } = await db.query(
    `INSERT INTO community_requests
    (title,description,city,contact_email,help_type)
    VALUES ($1,$2,$3,$4,$5)
    RETURNING *`,
    [title, description, city, contact_email, help_type]
  );

  res.status(201).json(rows[0]);
});

app.get('/community/requests/:id', async (req, res) => {
  const { rows } = await db.query(
    `SELECT r.*, COALESCE(COUNT(v.id), 0)::int AS volunteers_count
     FROM community_requests r
     LEFT JOIN community_volunteers v ON v.request_id = r.id
     WHERE r.id=$1
     GROUP BY r.id`,
    [req.params.id]
  );

  if (!rows[0]) return res.status(404).json({ error: 'Request not found' });
  res.json(rows[0]);
});

app.post('/community/requests/:id/volunteer', async (req, res) => {
  const { volunteer_name, volunteer_email, message } = req.body;

  if (!volunteer_name || !volunteer_email) {
    return res.status(400).json({
      error: 'volunteer_name and volunteer_email are required'
    });
  }

  const { rows: requestRows } = await db.query(
    'SELECT * FROM community_requests WHERE id=$1',
    [req.params.id]
  );

  if (!requestRows[0]) return res.status(404).json({ error: 'Request not found' });

  const { rows } = await db.query(
    `INSERT INTO community_volunteers
    (request_id,volunteer_name,volunteer_email,message)
    VALUES ($1,$2,$3,$4)
    RETURNING *`,
    [req.params.id, volunteer_name, volunteer_email, message || null]
  );

  await mailer.sendMail({
    to: requestRows[0].contact_email,
    subject: `New volunteer for ${requestRows[0].title}`,
    text: `${volunteer_name} (${volunteer_email}) volunteered to help.
Message: ${message || 'No message provided.'}`
  });

  res.status(201).json(rows[0]);
});

/* ---------- HISTORY ---------- */
app.get("/bookings/:email", async (req, res) => {
  const { rows } = await db.query(
    `SELECT e.title_en,e.city
     FROM bookings b JOIN events e ON e.id=b.event_id
     WHERE b.email=$1`,
    [req.params.email]
  );
  res.json(rows);
});

app.listen(process.env.PORT || 3000);
