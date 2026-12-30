import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CAMPUS_CENTER,
  CATEGORY_STYLE,
  VERIFICATION_BADGE,
  formatDistance,
  formatTimeAgo
} from '../src/utils/mapConfig.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('CAMPUS_CENTER points to verified Presidency University Bengaluru coordinates', () => {
  assert.ok(CAMPUS_CENTER[0] > 13.16 && CAMPUS_CENTER[0] < 13.18);
  assert.ok(CAMPUS_CENTER[1] > 77.53 && CAMPUS_CENTER[1] < 77.54);
});

test('formatDistance formats meters and kilometers accurately', () => {
  assert.equal(formatDistance(null), '—');
  assert.equal(formatDistance(350), '350 m');
  assert.equal(formatDistance(1250), '1.25 km');
});

test('formatTimeAgo handles recent timestamps', () => {
  assert.equal(formatTimeAgo(null), '—');
  assert.equal(formatTimeAgo(Date.now() - 2000), 'just now');
  assert.equal(formatTimeAgo(Date.now() - 25000), '25s ago');
});

test('Category styles and verification badges cover all required provenance states', () => {
  assert.ok(CATEGORY_STYLE.Academic);
  assert.ok(CATEGORY_STYLE.Entrance);
  assert.ok(VERIFICATION_BADGE.Verified);
  assert.ok(VERIFICATION_BADGE.Estimated);
  assert.ok(VERIFICATION_BADGE['Pending verification']);
});

test('Frontend components contain 3-state mobile sheet, bottom nav, GPS watchPosition, and provisional cabin controls', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf-8');
  const facSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'faculty', 'FacultyDirectory.jsx'), 'utf-8');
  const geoSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'hooks', 'useGeolocation.js'), 'utf-8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'main.css'), 'utf-8');
  const chatSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'chat', 'CampusChatbot.jsx'), 'utf-8');
  const loginSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'auth', 'LoginPage.jsx'), 'utf-8');
  const stepSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'steps', 'DailyStepTracker.jsx'), 'utf-8');
  const reviewSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'modals', 'ReviewModal.jsx'), 'utf-8');
  const avatarSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'avatar', 'WalkingAvatar.jsx'), 'utf-8');

  assert.ok(geoSrc.includes('navigator.geolocation.watchPosition'));
  assert.ok(appSrc.includes('Presidency Maps'));
  assert.ok(appSrc.includes('CampusChatbot'));
  assert.ok(appSrc.includes('LoginPage'));
  assert.ok(appSrc.includes('DailyStepTracker'));
  assert.ok(appSrc.includes('ReviewModal'));
  assert.ok(appSrc.includes('WalkingAvatar'));
  assert.ok(avatarSrc.includes('pm-bitmoji-svg'));
  assert.ok(reviewSrc.includes('How Was Your Experience?'));
  assert.ok(stepSrc.includes('Daily Walking Steps'));
  assert.ok(stepSrc.includes('10000'));
  assert.ok(loginSrc.includes('Student Login'));
  assert.ok(loginSrc.includes('Faculty Login'));
  assert.ok(loginSrc.includes('Continue Directly as Visitor'));
  assert.ok(appSrc.includes('Start Navigation'));
  assert.ok(appSrc.includes('pm-mobile-bottom-nav'));
  assert.ok(appSrc.includes('pm-desktop-collapse-tab'));
  assert.ok(appSrc.includes('PROVISIONAL — NOT VERIFIED'));
  assert.ok(facSrc.includes('View on Map'));
  assert.ok(chatSrc.includes('Presidency Maps Assistant'));
  assert.ok(chatSrc.includes('sendChatMessage'));
  assert.ok(cssSrc.includes('.pm-chatbot-drawer'));
  assert.ok(cssSrc.includes('.pm-crowd-slot-box'));
  assert.ok(cssSrc.includes('.pm-alt-route-card'));
  assert.ok(appSrc.includes('getCrowdStatus'));
  assert.ok(appSrc.includes('handleSelectRouteOption'));
  assert.ok(cssSrc.includes('@media (max-width: 900px)'));
  assert.ok(cssSrc.includes('@media (max-width: 1024px)'));
  assert.ok(cssSrc.includes('.pm-sidebar.sheet-half'));
  assert.ok(cssSrc.includes('.pm-sidebar.sheet-full'));
  assert.ok(cssSrc.includes('.pm-sheet-grabber'));
});


test('Upgraded client has code-split lazy modals, PWA manifest/SW, QR deep-link generator, voice search, and multi-stop directions', async () => {
  const { buildQrSvgDataUri } = await import('../src/utils/qrSvg.js');
  const qrDataUri = buildQrSvgDataUri('https://presidencymaps.edu/?loc=school_of_management');
  assert.ok(qrDataUri.startsWith('data:image/svg+xml;utf8,'));
  assert.ok(decodeURIComponent(qrDataUri).includes('<svg'));

  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf-8');
  const dirSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'sidebar', 'DirectionsPanel.jsx'), 'utf-8');
  const destSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'sidebar', 'DestinationCard.jsx'), 'utf-8');
  const manifestExists = fs.existsSync(path.join(__dirname, '..', 'public', 'manifest.webmanifest'));
  const swExists = fs.existsSync(path.join(__dirname, '..', 'public', 'sw.js'));

  assert.ok(manifestExists);
  assert.ok(swExists);
  assert.ok(appSrc.includes('lazy(() => import('));
  assert.ok(appSrc.includes('useVoiceInput'));
  assert.ok(appSrc.includes('calculateMultiRoute'));
  assert.ok(dirSrc.includes('Add Stop'));
  assert.ok(dirSrc.includes('Preview Walk'));
  assert.ok(destSrc.includes('buildQrSvgDataUri'));
});

test('Real-world campus operations: Campus Pulse modal, Nearest Essential Dijkstra finder, HUD arrival & off-campus geofence exist', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf-8');
  const hudSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'navigation', 'TurnByTurnHUD.jsx'), 'utf-8');
  const pulseSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'pulse', 'CampusPulseModal.jsx'), 'utf-8');

  assert.ok(appSrc.includes('CampusPulseModal'));
  assert.ok(appSrc.includes('handleFindNearestEssential'));
  assert.ok(appSrc.includes('offCampusInfo'));
  assert.ok(appSrc.includes('pm_cached_route'));
  assert.ok(hudSrc.includes('pm-hud-arrival-bar'));
  assert.ok(hudSrc.includes('pm-hud-progress-track'));
  assert.ok(pulseSrc.includes('Live Campus Pulse & Operations Board'));
  assert.ok(pulseSrc.includes('Looks Crowded Here'));
});

test('Ola/Uber Ride Card UI, Auto-Optimize Order, Stop Reordering, and QR Start Scanner exist', async () => {
  const { buildCampusShareUrl, parseCampusQrPayload } = await import('../src/utils/qrSvg.js');

  const startUrl = buildCampusShareUrl({ startLocationId: 'canteen' });
  assert.ok(startUrl.includes('?start=canteen'));

  const parsedStart = parseCampusQrPayload('https://presidency-maps.vercel.app/?start=central_library');
  assert.equal(parsedStart.type, 'start');
  assert.equal(parsedStart.locationId, 'central_library');

  const parsedDest = parseCampusQrPayload('https://presidency-maps.vercel.app/?loc=school_of_management');
  assert.equal(parsedDest.type, 'location');
  assert.equal(parsedDest.locationId, 'school_of_management');

  const dirSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'sidebar', 'DirectionsPanel.jsx'), 'utf-8');
  const qrModalSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'modals', 'QrScannerModal.jsx'), 'utf-8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'main.css'), 'utf-8');

  assert.ok(dirSrc.includes('pm-ride-card'));
  assert.ok(dirSrc.includes('Auto-Optimize Order'));
  assert.ok(dirSrc.includes('Scan QR Start'));
  assert.ok(dirSrc.includes('onMoveStop'));
  assert.ok(qrModalSrc.includes('Scan Campus Location QR'));
  assert.ok(qrModalSrc.includes('parseCampusQrPayload'));
  assert.ok(cssSrc.includes('.pm-ride-card'));
  assert.ok(cssSrc.includes('.pm-stop-num-pin'));
});

test('Dedicated full-page Admin & Field Surveyor portal routes (/admin & /surveyor) exist', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf-8');
  const adminSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'admin', 'AdminDashboard.jsx'), 'utf-8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'main.css'), 'utf-8');

  assert.ok(appSrc.includes('resolvePageFromPath'));
  assert.ok(appSrc.includes("'/admin'"));
  assert.ok(appSrc.includes("'/surveyor'"));
  assert.ok(adminSrc.includes('pm-admin-page'));
  assert.ok(adminSrc.includes('pm-admin-auth-page'));
  assert.ok(adminSrc.includes('Field Surveyor'));
  assert.ok(adminSrc.includes('Upload Verified Building Photo'));
  assert.ok(cssSrc.includes('.pm-admin-rail'));
});

test('Presidency University welcome splash loader displays official logo and Welcome to Presidency message', () => {
  const indexSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf-8');
  const loaderSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'common', 'WelcomeLoader.jsx'), 'utf-8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf-8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'main.css'), 'utf-8');
  const logoExists = fs.existsSync(path.join(__dirname, '..', 'public', 'presidency-logo.png'));

  assert.equal(logoExists, true);
  assert.ok(indexSrc.includes('/presidency-logo.png'));
  assert.ok(indexSrc.includes('Welcome to Presidency'));
  assert.ok(loaderSrc.includes('/presidency-logo.png'));
  assert.ok(loaderSrc.includes('Welcome to Presidency'));
  assert.ok(appSrc.includes('WelcomeLoader'));
  assert.ok(appSrc.includes('10000'));
  assert.ok(cssSrc.includes('.pm-welcome-loader'));
});
