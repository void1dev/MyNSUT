# MyNSUT — NSUT IMS Attendance & Bunk Tracker

A modern web application for Netaji Subhas University of Technology (NSUT) students to sign in using their official IMS portal credentials (`https://www.imsnsit.org/imsnsit/student.htm`) — Roll Number / User ID, Password, and live CAPTCHA — and view a clean, interactive attendance dashboard.

## Features

- **Live NSUT IMS Session Proxy**: Initializes a session on `imsnsit.org`, streams the live security CAPTCHA directly to the login UI for the student to solve, and submits credentials without storing passwords or cookies on disk.
- **Subject-Wise Attendance & 75% Calculator**: Calculates attendance percentage, safe bunk count, and consecutive classes needed to reach a configurable target (60%–95%, default 75%).
- **Interactive What-If Simulator**: Test attending (`+Attend`) or missing (`+Bunk`) upcoming classes per subject in real time.
- **Multiple Views**: Switch between subject cards, a sortable summary table, and a date-wise attendance log (when provided by IMS).
- **Demo Mode**: Preview the full dashboard UI without entering live IMS credentials.

## Getting Started

```bash
npm install
npm run dev
```

- Frontend (Vite): `http://localhost:5173`
- Backend API (Express): `http://localhost:3001`

### Production Build

```bash
npm run build
npm start
```

## Deploy to Run on Any Device

Because **MyNSUT** includes an Express proxy ([server/index.js](server/index.js)) that talks to `imsnsit.org`, host it on any Node.js platform (Node 20+) so anyone can open it over HTTPS on any phone, tablet, or laptop:

- **Vercel (Serverless)**: Connect your GitHub repo on [vercel.com](https://vercel.com) — [vercel.json](vercel.json) and [api/index.js](api/index.js) route `/api/*` through stateless encrypted session tokens automatically (optionally set `SESSION_SECRET` in Vercel Environment Variables).
- **Render (Free tier blueprint)**: Push this folder to a GitHub repo, create a **New Web Service** (or **Blueprint** using [render.yaml](render.yaml)) on [render.com](https://render.com) with Build Command `npm ci && npm run build` and Start Command `npm start`.
- **Railway / Koyeb / VPS**: Connect the GitHub repo (or deploy using [Dockerfile](Dockerfile)); the server automatically reads `process.env.PORT` and binds to `0.0.0.0`.
- **Install on Phone Home Screen**: Once live over HTTPS, tap **Share -> Add to Home Screen** on iPhone/iPad or **Install App** in Android Chrome to launch MyNSUT standalone.

### Run Unit Tests

```bash
npm test
```
