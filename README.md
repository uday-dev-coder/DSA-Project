# Presidency Maps — Smart Campus Navigation Platform

**Full Name:** Presidency University Smart Campus Navigation and Real-Time Location Intelligence System  
**Tagline:** *Explore Campus. Find Your Way. Navigate Smarter.*  
**Campus:** Presidency University, Itgalpura, Rajanukunte, Yelahanka, Bengaluru, Karnataka, India

---

## Key Capabilities

- **Google Maps-Inspired Full-Screen Interface:** Interactive Leaflet.js map centered on Presidency University's verified coordinates (`13.1695, 77.5352`), with floating search bar, category chips, desktop sidebar, bottom navigation card, and responsive mobile bottom sheet.
- **Independent Dijkstra Shortest-Path Engine:** Custom JavaScript adjacency list + binary min-heap (`server/src/routing/dijkstra.js`) running over 53 verified OpenStreetMap campus walkway nodes and 60 weighted edges (measured Haversine polyline distances).
- **GPS-to-Graph Virtual Node Snapping & Deviation Rerouting:** Real `navigator.geolocation.watchPosition()` integration projects live coordinates onto the nearest eligible walkable edge segment and automatically recalculates via Dijkstra if the user deviates or an administrator closes a pathway.
- **Live Pathway Conditions & Real-Time Updates:** Socket.IO broadcasts administrator pathway closures, maintenance states, congestion updates, approved user barrier reports, and newly approved campus photographs in real time.
- **Data Provenance & Campus Survey Mode:** Every location and pathway tracks `source`, `verificationStatus` (`Verified`, `Estimated`, `Pending verification`, `Needs correction`), `lastVerifiedAt`, `verificationMethod`, and `confidenceLevel`. Includes on-site GPS capture, walked pathway recording, Data Quality Report, GeoJSON/CSV export, and controlled OpenStreetMap synchronization.
- **Verified Campus Photographs:** Serves MIT-licensed Presidency University photographs (`karishmadanish/campus-explorer`) with caption/source metadata and an admin moderation queue for new uploads.
- **Consent-Based Live Location Sharing:** Explicit opt-in temporary sessions scoped by cryptographic `shareId` with automatic TTL expiration and immediate stop control.

---

## Tech Stack

- **Frontend:** React 18, Vite, JavaScript, Normal CSS, Lucide React, Leaflet & React-Leaflet, Socket.IO Client
- **Backend:** Node.js, Express.js, MongoDB + Mongoose, Socket.IO, JWT + HTTP-only Cookies, bcryptjs, Multer, Helmet, express-rate-limit

---

## Setup & Running Locally

### Prerequisites
- Node.js 20+
- MongoDB running locally on `mongodb://127.0.0.1:27017` (or set `MONGODB_URI`)

### 1. Configure Environment
Copy `server/.env.example` to `server/.env` and set strong values for `JWT_SECRET`, `ADMIN_PASSWORD`, and `SURVEYOR_PASSWORD`.
> **HTTPS Note:** Browser Geolocation (`navigator.geolocation.watchPosition`) requires a secure HTTPS context in production (or `localhost` during local development).

### 2. Install & Seed Database
```bash
npm --prefix server install
npm --prefix client install
npm --prefix server run seed
```

### 3. Run Development Servers
```bash
# Terminal 1 (Backend API + Socket.IO on port 5005)
npm run dev:server

# Terminal 2 (Vite React Frontend on port 5173)
npm run dev:client
```

### 4. Run Automated Tests & Production Build
```bash
npm test --prefix server
npm test --prefix client
npm run build:client
```
