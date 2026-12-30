import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  Crosshair,
  Layers,
  MapPin,
  Menu,
  Mic,
  MicOff,
  Navigation,
  QrCode,
  Search,
  Share2,
  Shield,
  Star,
  StopCircle,
  Users,
  X
} from 'lucide-react';
import { api } from './services/api.js';
import { useGeolocation } from './hooks/useGeolocation.js';
import { useSocket } from './hooks/useSocket.js';
import { useSpeechGuidance } from './hooks/useSpeechGuidance.js';
import { useVoiceInput } from './hooks/useVoiceInput.js';
import CampusMap from './components/map/CampusMap.jsx';
import DestinationCard from './components/sidebar/DestinationCard.jsx';
import DirectionsPanel from './components/sidebar/DirectionsPanel.jsx';
import TurnByTurnHUD from './components/navigation/TurnByTurnHUD.jsx';
import CampusChatbot from './components/chat/CampusChatbot.jsx';
import DailyStepTracker from './components/steps/DailyStepTracker.jsx';
import WalkingAvatar from './components/avatar/WalkingAvatar.jsx';
import WelcomeLoader from './components/common/WelcomeLoader.jsx';
import { CAMPUS_CENTER, formatDistance, formatTimeAgo } from './utils/mapConfig.js';
import { io as ioClient } from 'socket.io-client';

const LiveSharingModal = lazy(() => import('./components/modals/LiveSharingModal.jsx'));
const ReportIssueModal = lazy(() => import('./components/modals/ReportIssueModal.jsx'));
const AdminDashboard = lazy(() => import('./components/admin/AdminDashboard.jsx'));
const IndoorFloorViewer = lazy(() => import('./components/indoor/IndoorFloorViewer.jsx'));
const FacultyDirectory = lazy(() => import('./components/faculty/FacultyDirectory.jsx'));
const LoginPage = lazy(() => import('./components/auth/LoginPage.jsx'));
const ReviewModal = lazy(() => import('./components/modals/ReviewModal.jsx'));
const CampusPulseModal = lazy(() => import('./components/pulse/CampusPulseModal.jsx'));
const QrScannerModal = lazy(() => import('./components/modals/QrScannerModal.jsx'));

const QUICK_CATEGORIES = ['All', 'Academic', 'Administrative', 'Dining', 'Facility', 'Sports', 'Parking', 'Health'];

function getIstTodayKey() {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

function clientHaversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dp = toRad(lat2 - lat1);
  const dl = toRad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
}

function loadVisitorStepSummary() {
  const dateKey = getIstTodayKey();
  const savedGoal = Number(localStorage.getItem('pm_visitor_step_goal')) || 10000;
  try {
    const raw = JSON.parse(localStorage.getItem(`pm_visitor_steps_${dateKey}`) || 'null');
    if (raw) {
      return {
        dateKey,
        steps: raw.steps || 0,
        distanceMeters: raw.distanceMeters || 0,
        targetSteps: savedGoal,
        walks: raw.walks || []
      };
    }
  } catch {
    // Ignore corrupt local visitor step storage
  }
  return { dateKey, steps: 0, distanceMeters: 0, targetSteps: savedGoal, walks: [] };
}

function resolvePageFromPath(pathname) {
  if (pathname === '/login') return 'login';
  if (pathname === '/surveyor') return 'surveyor';
  if (pathname === '/admin') return 'admin';
  return 'map';
}

export default function App() {
  const [locations, setLocations] = useState([]);
  const [overlays, setOverlays] = useState(null);
  const [pathways, setPathways] = useState([]);
  const [graphNodes, setGraphNodes] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [roomsList, setRoomsList] = useState([]);
  const [adminSession, setAdminSession] = useState(null);
  const [campusUser, setCampusUser] = useState(null); // null => Visitor (no auth required); object => Student/Faculty
  const [currentPage, setCurrentPage] = useState(() => resolvePageFromPath(window.location.pathname));
  const [initialCampusLoaded, setInitialCampusLoaded] = useState(false);
  const [minSplashDone, setMinSplashDone] = useState(false);
  const [welcomePhase, setWelcomePhase] = useState('visible'); // 'visible' | 'exiting' | 'done'
  const [stepSummary, setStepSummary] = useState(() => loadVisitorStepSummary());
  const prevGpsCoordRef = useRef(null);
  const gpsAccumDistRef = useRef(0);

  // Sidebar & 3-state mobile bottom sheet ('collapsed' | 'half' | 'full')
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sheetState, setSheetState] = useState('collapsed');
  const [activeView, setActiveView] = useState('explore'); // explore | directions | faculty | saved | nearby

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchResults, setSearchResults] = useState([]);
  const [showDropdown, setShowDropdown] = useState(false);

  // Selection, Faculty focus & Saved/Recents
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [focusedFaculty, setFocusedFaculty] = useState(null);
  const [pendingProvisionalFaculty, setPendingProvisionalFaculty] = useState(null);
  const [focusTarget, setFocusTarget] = useState(null);
  const [favorites, setFavorites] = useState(() =>
    JSON.parse(localStorage.getItem('pm_favorites') || '[]')
  );
  const [recents, setRecents] = useState(() =>
    JSON.parse(localStorage.getItem('pm_recents') || '[]')
  );

  // Directions & Multi-Level Dijkstra Routing state
  const [startMode, setStartMode] = useState('manual'); // 'gps' | 'manual'
  const [manualStartId, setManualStartId] = useState('university_entrance');
  const [destinationId, setDestinationId] = useState('');
  const [waypoints, setWaypoints] = useState([]);
  const [optimizeStopOrder, setOptimizeStopOrder] = useState(true);
  const [destinationRoom, setDestinationRoom] = useState(null);
  const [destinationFaculty, setDestinationFaculty] = useState(null);
  const [preferences, setPreferences] = useState({
    avoidStairs: false,
    preferRamps: false,
    wheelchairOnly: false,
    avoidRestricted: true,
    avoidCrowds: false
  });
  const [crowdTimeSlot, setCrowdTimeSlot] = useState('auto');
  const [crowdAdvisory, setCrowdAdvisory] = useState(null);
  const [showCrowdOverlay, setShowCrowdOverlay] = useState(true);
  const [activeRoute, setActiveRoute] = useState(null);
  const [routeError, setRouteError] = useState('');
  const [calculatingRoute, setCalculatingRoute] = useState(false);

  // Indoor Floor Viewer modal state
  const [indoorViewer, setIndoorViewer] = useState({
    isOpen: false,
    buildingId: null,
    floorId: null,
    roomId: null
  });

  // Live Turn-by-Turn Navigation state
  const [isNavigating, setIsNavigating] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [rerouteNotice, setRerouteNotice] = useState('');
  const lastRerouteCheckRef = useRef(0);

  // Nearby facilities
  const [nearbyList, setNearbyList] = useState([]);

  // Modals & Admin
  const [showSharingModal, setShowSharingModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [showPulseModal, setShowPulseModal] = useState(false);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [findingEssential, setFindingEssential] = useState('');
  const [reviewStats, setReviewStats] = useState({ totalReviews: 0, averageRating: 0 });
  const searchInputRef = useRef(null);
  const sheetTouchStartYRef = useRef(null);
  const sidebarScrollRef = useRef(null);

  useEffect(() => {
    if (sidebarScrollRef.current) {
      sidebarScrollRef.current.scrollTop = 0;
    }
  }, [activeView, selectedLocation?.locationId]);
  const [adminFacultyAssignTarget, setAdminFacultyAssignTarget] = useState(null);
  const [showGpsDetails, setShowGpsDetails] = useState(false);
  const [placementMode, setPlacementMode] = useState(null);
  const [nodePickMode, setNodePickMode] = useState(null);
  const [adminPathNodes, setAdminPathNodes] = useState(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [previewCoord, setPreviewCoord] = useState(null);
  const [photoRefreshTick, setPhotoRefreshTick] = useState(0);

  // Opt-in Live Location Sharing state
  const [activeShare, setActiveShare] = useState(null);
  const [watchingShareId, setWatchingShareId] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('share') || '';
  });
  const [sharedPeerLocation, setSharedPeerLocation] = useState(null);
  const shareSocketRef = useRef(null);

  // Toast
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const showToast = useCallback((text, tone = 'info') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ text, tone });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  // Hooks: Real GPS & Voice
  const {
    status: gpsStatus,
    errorMessage: gpsError,
    position: userPosition,
    poorAccuracy,
    isTracking: isTrackingGps,
    startTracking,
    stopTracking,
    clearError: clearGpsError
  } = useGeolocation();

  const { voiceEnabled, setVoiceEnabled, speak, stopSpeaking } = useSpeechGuidance();

  const {
    supported: voiceSearchSupported,
    listening: voiceSearchListening,
    toggleListening: toggleVoiceSearch
  } = useVoiceInput({
    onTranscript: (spoken) => {
      setSearchQuery(spoken);
      setShowDropdown(true);
      showToast(`Heard: "${spoken}"`, 'info');
    }
  });

  // Load last cached route when device comes up offline indoors
  useEffect(() => {
    if (!navigator.onLine && !activeRoute) {
      try {
        const cached = JSON.parse(localStorage.getItem('pm_cached_route') || 'null');
        if (cached?.coordinates?.length) {
          setActiveRoute(cached);
          showToast('Offline mode: restored last calculated campus route.', 'info');
        }
      } catch {
        // Ignore corrupt offline cache
      }
    }
  }, [activeRoute, showToast]);

  // Global keyboard productivity shortcuts: '/' or Ctrl+K focuses search, Escape closes dropdowns
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setShowDropdown(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Load initial campus dataset
  const loadCampusData = useCallback(async () => {
    try {
      const [locsRes, ovRes, pwRes, deptRes, rmRes] = await Promise.all([
        api.getLocations(),
        api.getOverlays(),
        api.getPathways(),
        api.getDepartments().catch(() => ({ departments: [] })),
        api.searchRooms('').catch(() => ({ rooms: [] }))
      ]);
      setLocations(locsRes.locations || []);
      setOverlays(ovRes);
      setPathways(pwRes.pathways || []);
      setGraphNodes(pwRes.nodes || []);
      setDepartments(deptRes.departments || []);
      setRoomsList(rmRes.rooms || []);
    } catch (err) {
      showToast(`Failed to load campus data: ${err.message}`, 'error');
    } finally {
      setInitialCampusLoaded(true);
    }
  }, [showToast]);

  const dismissWelcome = useCallback(() => {
    setWelcomePhase((prev) => (prev === 'done' ? 'done' : 'exiting'));
  }, []);

  useEffect(() => {
    const minTimer = setTimeout(() => setMinSplashDone(true), 10000);
    const maxTimer = setTimeout(() => setInitialCampusLoaded(true), 10000);
    return () => {
      clearTimeout(minTimer);
      clearTimeout(maxTimer);
    };
  }, []);

  useEffect(() => {
    if (welcomePhase === 'visible' && initialCampusLoaded && minSplashDone) {
      setWelcomePhase('exiting');
    }
  }, [welcomePhase, initialCampusLoaded, minSplashDone]);

  useEffect(() => {
    if (welcomePhase !== 'exiting') return undefined;
    const hideTimer = setTimeout(() => setWelcomePhase('done'), 380);
    return () => clearTimeout(hideTimer);
  }, [welcomePhase]);

  useEffect(() => {
    loadCampusData();
    api.adminMe().then((res) => setAdminSession(res.user)).catch(() => setAdminSession(null));
    api.userMe().then((res) => setCampusUser(res.user || null)).catch(() => setCampusUser(null));
    api
      .getReviews(1)
      .then((res) => setReviewStats({ totalReviews: res.totalReviews || 0, averageRating: res.averageRating || 0 }))
      .catch(() => {});
  }, [loadCampusData]);

  // Deep-link & QR URL restoration (?start=... sets origin; ?loc=... / ?building=... opens destination)
  const deepLinkAppliedRef = useRef(false);
  useEffect(() => {
    if (deepLinkAppliedRef.current || locations.length === 0) return;
    deepLinkAppliedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const startQrId = params.get('start');
    const locId = params.get('loc');
    const bId = params.get('building');
    const fId = params.get('floor');
    const rId = params.get('room');
    if (startQrId) {
      const matchedStart = locations.find((l) => l.locationId === startQrId);
      if (matchedStart) {
        setStartMode('manual');
        setManualStartId(matchedStart.locationId);
        setSelectedLocation(matchedStart);
        setActiveView('directions');
        setSidebarOpen(true);
        setSheetState('half');
        if (matchedStart.latitude != null && matchedStart.longitude != null) {
          setFocusTarget({ lat: matchedStart.latitude, lon: matchedStart.longitude, zoom: 18, ts: Date.now() });
        }
        showToast(`QR Checked In! Starting point set to ${matchedStart.officialName}.`, 'success');
      }
    } else if (bId) {
      const matchedLoc = locations.find((l) => l.locationId === bId);
      if (matchedLoc) {
        setSelectedLocation(matchedLoc);
        if (matchedLoc.latitude != null && matchedLoc.longitude != null) {
          setFocusTarget({ lat: matchedLoc.latitude, lon: matchedLoc.longitude, zoom: 18, ts: Date.now() });
        }
      }
      setIndoorViewer({ isOpen: true, buildingId: bId, floorId: fId || null, roomId: rId || null });
    } else if (locId) {
      const matchedLoc = locations.find((l) => l.locationId === locId);
      if (matchedLoc) {
        setSelectedLocation(matchedLoc);
        setActiveView('explore');
        setSidebarOpen(true);
        setSheetState('half');
        if (matchedLoc.latitude != null && matchedLoc.longitude != null) {
          setFocusTarget({ lat: matchedLoc.latitude, lon: matchedLoc.longitude, zoom: 18, ts: Date.now() });
        }
      }
    }
  }, [locations]);

  // Animated Route Preview Simulation along activeRoute polyline (clearly separate from live GPS)
  useEffect(() => {
    const coords = activeRoute?.outdoorCoordinates?.length >= 2 ? activeRoute.outdoorCoordinates : activeRoute?.coordinates;
    if (!isPreviewing || !coords || coords.length < 2) {
      setPreviewCoord(null);
      return;
    }
    let idx = 0;
    setPreviewCoord(coords[0]);
    const timer = setInterval(() => {
      idx += 1;
      if (idx >= coords.length) {
        clearInterval(timer);
        setIsPreviewing(false);
        setPreviewCoord(null);
        showToast('Route preview walk simulation completed.', 'info');
        return;
      }
      setPreviewCoord(coords[idx]);
    }, 280);
    return () => clearInterval(timer);
  }, [isPreviewing, activeRoute, showToast]);

  // Keep browser Back/Forward synced across '/', '/login', '/admin', and '/surveyor'
  useEffect(() => {
    const onPopState = () => {
      setCurrentPage(resolvePageFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToPage = useCallback((page) => {
    const targetPath =
      page === 'login'
        ? '/login'
        : page === 'admin'
          ? '/admin'
          : page === 'surveyor'
            ? '/surveyor'
            : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setCurrentPage(page);
  }, []);

  const handleLogoutToVisitor = useCallback(async () => {
    try {
      await api.userLogout();
    } catch {
      // Ignore offline logout error
    }
    sessionStorage.removeItem('pm_user_token');
    setCampusUser(null);
    showToast('Switched to Visitor mode (guest access).', 'info');
  }, [showToast]);

  // Sync per-user daily walking step count & goal whenever role changes (Visitor localStorage vs MongoDB for Student/Faculty)
  useEffect(() => {
    if (campusUser) {
      api
        .getTodaySteps()
        .then((res) => setStepSummary(res))
        .catch(() => {});
    } else {
      setStepSummary(loadVisitorStepSummary());
    }
  }, [campusUser]);

  const handleSaveStepTarget = useCallback(
    async (newTarget) => {
      if (campusUser) {
        const res = await api.updateStepTarget(newTarget);
        setStepSummary(res);
      } else {
        localStorage.setItem('pm_visitor_step_goal', String(newTarget));
        setStepSummary((prev) => ({ ...prev, targetSteps: newTarget }));
      }
      showToast(`Daily walking goal fixed to ${newTarget.toLocaleString()} steps!`, 'success');
    },
    [campusUser, showToast]
  );

  const handleLogWalk = useCallback(
    async ({ distanceMeters, label = 'Campus Walk', source = 'route', silent = false }) => {
      const meters = Math.max(0, Math.round(Number(distanceMeters) || 0));
      const addedSteps = Math.max(1, Math.round(meters / 0.75));
      if (campusUser) {
        try {
          const res = await api.logWalkSteps({ distanceMeters: meters, steps: addedSteps, label, source });
          setStepSummary(res);
          if (!silent) {
            showToast(
              `+${addedSteps.toLocaleString()} steps logged (${res.steps.toLocaleString()} / ${res.targetSteps.toLocaleString()})`,
              res.goalReached ? 'success' : 'info'
            );
          }
        } catch (err) {
          if (!silent) showToast(`Could not log steps: ${err.message}`, 'error');
        }
      } else {
        const dateKey = getIstTodayKey();
        setStepSummary((prev) => {
          const entry = {
            label,
            distanceMeters: meters,
            steps: addedSteps,
            source,
            loggedAt: new Date().toISOString()
          };
          const next = {
            ...prev,
            dateKey,
            steps: (prev.steps || 0) + addedSteps,
            distanceMeters: (prev.distanceMeters || 0) + meters,
            walks: [entry, ...(prev.walks || [])].slice(0, 20)
          };
          localStorage.setItem(`pm_visitor_steps_${dateKey}`, JSON.stringify(next));
          if (!silent) {
            showToast(
              `+${addedSteps.toLocaleString()} steps logged (${next.steps.toLocaleString()} / ${next.targetSteps.toLocaleString()})`,
              next.steps >= next.targetSteps ? 'success' : 'info'
            );
          }
          return next;
        });
      }
    },
    [campusUser, showToast]
  );

  // Accumulate real live GPS movement distance into today's walking steps (ignores jitter & poor accuracy)
  useEffect(() => {
    if (!userPosition || userPosition.accuracy > 35) {
      return;
    }
    const prev = prevGpsCoordRef.current;
    prevGpsCoordRef.current = { lat: userPosition.latitude, lon: userPosition.longitude };
    if (!prev) return;

    const delta = clientHaversineMeters(prev.lat, prev.lon, userPosition.latitude, userPosition.longitude);
    if (delta >= 2 && delta <= 60) {
      gpsAccumDistRef.current += delta;
      if (gpsAccumDistRef.current >= 15) {
        const walkedMeters = Math.round(gpsAccumDistRef.current);
        gpsAccumDistRef.current = 0;
        handleLogWalk({
          distanceMeters: walkedMeters,
          label: 'Live GPS Campus Walk',
          source: 'gps',
          silent: true
        });
      }
    }
  }, [handleLogWalk, userPosition]);

  // Load Time-Window & Event Crowd Advisory whenever selected slot changes
  useEffect(() => {
    api
      .getCrowdStatus(crowdTimeSlot)
      .then((res) => setCrowdAdvisory(res))
      .catch(() => {});
  }, [crowdTimeSlot, pathways.length]);

  // Ask for GPS permission on load (non-blocking; falls back cleanly to University Main Entrance if denied)
  useEffect(() => {
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((res) => {
          if (res.state === 'granted') {
            startTracking();
          }
        })
        .catch(() => {});
    }
  }, [startTracking]);

  // Switch start mode to GPS automatically when live position first arrives
  const autoSwitchedGpsRef = useRef(false);
  useEffect(() => {
    if (userPosition && !autoSwitchedGpsRef.current) {
      autoSwitchedGpsRef.current = true;
      setStartMode('gps');
    }
  }, [userPosition]);

  // Automatically fall back from GPS mode to manual University Main Entrance if browser blocks GPS
  useEffect(() => {
    if (
      startMode === 'gps' &&
      !userPosition &&
      (gpsStatus === 'denied' || gpsStatus === 'unavailable' || gpsStatus === 'timeout')
    ) {
      setStartMode('manual');
      setRouteError((prev) => (prev.includes('Live GPS') ? '' : prev));
      showToast(
        'Browser blocked or lacked GPS access — switched Starting Point to manual entrance.',
        'warning'
      );
    }
  }, [gpsStatus, showToast, startMode, userPosition]);

  // Recalculate active route automatically when an admin closes/updates a pathway via Socket.IO
  const handlePathwaySocketUpdate = useCallback(
    async (payload) => {
      await loadCampusData();
      if (payload?.pathway) {
        showToast(
          `Live update: Pathway ${payload.pathway.edgeId} is now ${payload.pathway.status}.`,
          payload.pathway.status === 'Open' ? 'success' : 'warning'
        );
      }

      if (activeRoute && (destinationId || destinationRoom || destinationFaculty) && payload?.requiresReroute) {
        setIsRecalculating(true);
        setRerouteNotice('Pathway closure detected — recalculating route via Dijkstra...');
        try {
          const routePayload = {
            destinationLocationId: destinationId || undefined,
            destinationRoomId: destinationRoom?.roomId || undefined,
            destinationFacultyId: destinationFaculty?.facultyId || undefined,
            allowProvisionalDemo: Boolean(destinationFaculty?.isProvisional),
            preferences,
            timeSlot: crowdTimeSlot
          };
          if (startMode === 'gps' && userPosition) {
            routePayload.startCoordinates = {
              latitude: userPosition.latitude,
              longitude: userPosition.longitude
            };
          } else {
            routePayload.startLocationId = manualStartId;
          }
          const updated = await api.calculateRoute(routePayload);
          setActiveRoute(updated);
          setCurrentStepIdx(0);
          setRerouteNotice('Route updated to avoid closed pathway.');
          if (isNavigating) {
            speak('Pathway closure detected. Alternative route calculated.');
          }
        } catch (err) {
          setRouteError(err.message);
          setRerouteNotice(err.message);
        } finally {
          setIsRecalculating(false);
        }
      }
    },
    [
      activeRoute,
      crowdTimeSlot,
      destinationFaculty,
      destinationId,
      destinationRoom,
      isNavigating,
      loadCampusData,
      manualStartId,
      preferences,
      showToast,
      speak,
      startMode,
      userPosition
    ]
  );

  const { connected: socketConnected } = useSocket({
    onPathwayUpdated: handlePathwaySocketUpdate,
    onLocationUpdated: () => loadCampusData(),
    onPhotoApproved: ({ locationId }) => {
      if (selectedLocation?.locationId === locationId) {
        setPhotoRefreshTick((t) => t + 1);
      }
      showToast('A new verified campus photograph was published!', 'success');
    },
    onReportSubmitted: () => {}
  });

  // Live Location Sharing Socket Connection
  useEffect(() => {
    if (!activeShare && !watchingShareId) {
      shareSocketRef.current?.disconnect();
      shareSocketRef.current = null;
      return;
    }

    const sUrl = import.meta.env.VITE_API_BASE_URL || undefined;
    const sock = ioClient(sUrl, { transports: ['websocket', 'polling'] });
    shareSocketRef.current = sock;

    sock.on('connect', () => {
      if (watchingShareId) {
        sock.emit('sharing:join', { shareId: watchingShareId });
      }
    });
    sock.on('sharing:location', (loc) => {
      setSharedPeerLocation(loc);
    });
    sock.on('sharing:ended', () => {
      setSharedPeerLocation(null);
      setWatchingShareId('');
      showToast('Live location sharing session ended.', 'info');
    });

    return () => {
      sock.disconnect();
    };
  }, [activeShare, watchingShareId, showToast]);

  // Transmit user's real GPS position during active opt-in share session
  useEffect(() => {
    if (activeShare && userPosition && shareSocketRef.current?.connected) {
      shareSocketRef.current.emit('sharing:update', {
        shareId: activeShare.shareId,
        latitude: userPosition.latitude,
        longitude: userPosition.longitude,
        accuracy: userPosition.accuracy
      });
    }
  }, [activeShare, userPosition]);

  // Continuous Route Deviation Check during active Live Navigation
  useEffect(() => {
    if (!isNavigating || isPaused || !userPosition || !activeRoute?.coordinates?.length || (!destinationId && !destinationRoom && !destinationFaculty)) {
      return;
    }
    const now = Date.now();
    if (now - lastRerouteCheckRef.current < 5000) return;
    lastRerouteCheckRef.current = now;

    api
      .recalculateRoute({
        sessionId: activeRoute.sessionId,
        currentCoordinates: {
          latitude: userPosition.latitude,
          longitude: userPosition.longitude
        },
        accuracyMeters: userPosition.accuracy,
        activeRouteCoordinates: activeRoute.outdoorCoordinates || activeRoute.coordinates,
        destinationLocationId: destinationId || undefined,
        destinationRoomId: destinationRoom?.roomId || undefined,
        destinationFacultyId: destinationFaculty?.facultyId || undefined,
        allowProvisionalDemo: Boolean(destinationFaculty?.isProvisional),
        preferences,
        timeSlot: crowdTimeSlot
      })
      .then((res) => {
        if (res.recalculated && res.route) {
          setActiveRoute((prev) => ({ ...prev, ...res.route }));
          setCurrentStepIdx(0);
          setRerouteNotice(
            `Off route (${res.deviation.distanceFromRouteMeters}m) — recalculated via Dijkstra.`
          );
          speak('Recalculating route.');
        } else {
          setRerouteNotice('');
        }
      })
      .catch(() => {});
  }, [activeRoute, crowdTimeSlot, destinationFaculty, destinationId, destinationRoom, isNavigating, isPaused, preferences, speak, userPosition]);

  // Debounced live search autocomplete
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q && selectedCategory === 'All') {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .searchLocations(q, selectedCategory === 'All' ? '' : selectedCategory)
        .then((res) => setSearchResults(res.results || []))
        .catch(() => setSearchResults([]));
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, selectedCategory]);

  // Load nearby facilities when GPS or campus center updates
  useEffect(() => {
    const lat = userPosition?.latitude ?? CAMPUS_CENTER[0];
    const lon = userPosition?.longitude ?? CAMPUS_CENTER[1];
    api
      .getNearbyLocations(lat, lon)
      .then((res) => setNearbyList(res.locations || []))
      .catch(() => {});
  }, [userPosition?.latitude, userPosition?.longitude, locations.length]);

  const mappedLocations = useMemo(
    () => locations.filter((l) => l.latitude != null && l.longitude != null),
    [locations]
  );

  const filteredDirectory = useMemo(() => {
    if (selectedCategory === 'All') return locations;
    return locations.filter((l) => l.category === selectedCategory);
  }, [locations, selectedCategory]);

  const handleSelectLocation = useCallback((loc, customTitle = null) => {
    if (!loc) return;
    setSelectedLocation(loc);
    setShowDropdown(false);
    setActiveView('explore');
    setSidebarOpen(true);
    setSheetState('half');
    if (customTitle) setSearchQuery(customTitle);

    if (loc.latitude != null && loc.longitude != null) {
      setFocusTarget({ lat: loc.latitude, lon: loc.longitude, zoom: 18, ts: Date.now() });
    }

    setRecents((prev) => {
      const next = [loc.locationId, ...prev.filter((id) => id !== loc.locationId)].slice(0, 8);
      localStorage.setItem('pm_recents', JSON.stringify(next));
      return next;
    });
  }, []);

  const toggleFavorite = (locationId) => {
    setFavorites((prev) => {
      const next = prev.includes(locationId)
        ? prev.filter((id) => id !== locationId)
        : [...prev, locationId];
      localStorage.setItem('pm_favorites', JSON.stringify(next));
      return next;
    });
  };

  const computeAndSetRoute = useCallback(
    async ({
      locId = destinationId,
      roomObj = destinationRoom,
      facultyObj = destinationFaculty,
      allowProvisionalDemo = Boolean(destinationFaculty?.isProvisional),
      startModeOverride = null,
      preferencesOverride = null,
      timeSlotOverride = null
    } = {}) => {
      if (!locId && !roomObj && !facultyObj) return;
      setCalculatingRoute(true);
      setRouteError('');
      setRerouteNotice('');
      try {
        const effPrefs = preferencesOverride || preferences;
        const payload = {
          destinationLocationId: locId || undefined,
          destinationRoomId: roomObj?.roomId || undefined,
          destinationFacultyId: facultyObj?.facultyId || undefined,
          allowProvisionalDemo,
          preferences: effPrefs,
          timeSlot: timeSlotOverride || crowdTimeSlot
        };
        let effectiveStartMode = startModeOverride || startMode;
        if (
          effectiveStartMode === 'gps' &&
          !userPosition &&
          (gpsStatus === 'denied' || gpsStatus === 'unavailable' || gpsStatus === 'timeout')
        ) {
          effectiveStartMode = 'manual';
          setStartMode('manual');
          showToast('GPS blocked in current browser — routing from manual starting point.', 'info');
        }
        if (effectiveStartMode === 'gps') {
          if (!userPosition) {
            throw new Error(
              'Live GPS position not yet available. Enable GPS or choose University Main Entrance as your starting point.'
            );
          }
          payload.startCoordinates = {
            latitude: userPosition.latitude,
            longitude: userPosition.longitude
          };
          payload.startLabel = 'Your GPS Position';
        } else {
          payload.startLocationId = manualStartId || 'university_entrance';
        }

        const decodeStopTarget = (rawVal) => {
          const str = String(rawVal || '').trim();
          if (!str) return null;
          if (str.startsWith('dept:')) return { destinationDepartmentId: str.slice(5) };
          if (str.startsWith('room:')) return { destinationRoomId: str.slice(5) };
          return { destinationLocationId: str };
        };

        const validWaypoints = waypoints.filter(Boolean);
        let result;
        if (validWaypoints.length > 0 && !roomObj && !facultyObj) {
          const stops = [...validWaypoints, locId]
            .map(decodeStopTarget)
            .filter(Boolean);
          const multiPayload = {
            stops,
            optimizeOrder: optimizeStopOrder,
            preferences: effPrefs,
            timeSlot: payload.timeSlot,
            ...(payload.startCoordinates
              ? { startCoordinates: payload.startCoordinates, startLabel: payload.startLabel }
              : { startLocationId: payload.startLocationId })
          };
          result = await api.calculateMultiRoute(multiPayload);
        } else {
          const singleDecoded = !roomObj && !facultyObj ? decodeStopTarget(locId) : null;
          const singlePayload = singleDecoded
            ? { ...payload, destinationLocationId: undefined, ...singleDecoded }
            : payload;
          result = await api.calculateRoute(singlePayload);
        }
        setActiveRoute(result);
        try {
          localStorage.setItem('pm_cached_route', JSON.stringify(result));
        } catch {
          // Ignore storage quota errors
        }
        setIsPreviewing(false);
        setCurrentStepIdx(0);
        showToast(
          result.isProvisionalRoute
            ? `Provisional Demo Route: ${formatDistance(result.totalDistanceMeters)} (~${result.estimatedMinutes} min)`
            : result.isMultiStop
              ? `Multi-stop route (${result.stopCount} stops): ${formatDistance(result.totalDistanceMeters)} (~${result.estimatedMinutes} min)`
              : `Dijkstra route ready: ${formatDistance(result.totalDistanceMeters)} (~${result.estimatedMinutes} min)`,
          result.isProvisionalRoute ? 'warning' : 'success'
        );
      } catch (err) {
        setActiveRoute(null);
        setRouteError(err.message);
      } finally {
        setCalculatingRoute(false);
      }
    },
    [crowdTimeSlot, destinationFaculty, destinationId, destinationRoom, gpsStatus, manualStartId, optimizeStopOrder, preferences, showToast, startMode, userPosition, waypoints]
  );

  const handleOpenDirectionsTo = (loc) => {
    if (destinationId !== loc.locationId || destinationRoom || destinationFaculty) {
      setActiveRoute(null);
      setIsNavigating(false);
      setIsPaused(false);
      setCurrentStepIdx(0);
      setRerouteNotice('');
    }
    setDestinationId(loc.locationId);
    setDestinationRoom(null);
    setDestinationFaculty(null);
    setSelectedLocation(loc);
    setActiveView('directions');
    setSidebarOpen(true);
    setSheetState('half');
    setRouteError('');
  };

  const handleNavigateToRoom = (room, building, floor) => {
    const bLoc = locations.find((l) => l.locationId === (building?.locationId || room.buildingId)) || null;
    if (bLoc) {
      setSelectedLocation(bLoc);
      setDestinationId(bLoc.locationId);
      if (bLoc.latitude != null && bLoc.longitude != null) {
        setFocusTarget({ lat: bLoc.latitude, lon: bLoc.longitude, zoom: 18, ts: Date.now() });
      }
    }
    const roomObj = {
      roomId: room.roomId,
      buildingId: room.buildingId,
      floorId: room.floorId,
      label: `${room.roomNumber ? room.roomNumber + ' — ' : ''}${room.name} (${floor?.floorName || ''})`
    };
    setDestinationRoom(roomObj);
    setDestinationFaculty(null);
    setIndoorViewer((v) => ({ ...v, isOpen: false }));
    setActiveView('directions');
    setSidebarOpen(true);
    setSheetState('half');
    computeAndSetRoute({ locId: bLoc?.locationId, roomObj, facultyObj: null });
  };

  const handleViewFacultyOnMap = (member) => {
    const bLoc = locations.find((l) => l.locationId === (member.building?.locationId || member.buildingId)) || null;
    if (bLoc) {
      setSelectedLocation(bLoc);
      if (bLoc.latitude != null && bLoc.longitude != null) {
        setFocusTarget({ lat: bLoc.latitude, lon: bLoc.longitude, zoom: 19, ts: Date.now() });
      }
      setSheetState('collapsed');
      showToast(
        `${member.name} → ${bLoc.officialName} (${member.floor?.floorName || member.floorId || 'Floor'} • ${member.cabinNumber || 'Unassigned'})`,
        member.verificationStatus === 'Provisional' ? 'warning' : 'info'
      );
    } else {
      showToast(`No mapped campus building assigned yet for ${member.name}.`, 'warning');
    }
  };

  const handleNavigateToFaculty = (member, confirmedProvisional = false) => {
    const isVerified = member.verificationStatus === 'Verified';
    const isProvisional = member.verificationStatus === 'Provisional' || Boolean(member.isProvisional);

    if (!isVerified && !isProvisional) {
      showToast(`Cabin location for ${member.name} is not yet verified.`, 'warning');
      return;
    }

    if (!member.floorId || (!member.graphNodeId && !member.roomId)) {
      showToast(
        `Cannot draw route to ${member.name}: no valid floor plan and connected Dijkstra graph node exist.`,
        'warning'
      );
      return;
    }

    if (isProvisional && !confirmedProvisional) {
      setPendingProvisionalFaculty(member);
      return;
    }

    const bLoc = locations.find((l) => l.locationId === (member.building?.locationId || member.buildingId)) || null;
    if (bLoc) {
      setSelectedLocation(bLoc);
      setDestinationId(bLoc.locationId);
      if (bLoc.latitude != null && bLoc.longitude != null) {
        setFocusTarget({ lat: bLoc.latitude, lon: bLoc.longitude, zoom: 18, ts: Date.now() });
      }
    }
    const facObj = {
      facultyId: member.facultyId,
      name: member.name,
      buildingId: member.buildingId,
      floorId: member.floorId,
      roomId: member.roomId,
      cabinNumber: member.cabinNumber,
      isProvisional,
      label: isProvisional
        ? `${member.name} (${member.cabinNumber} • PROVISIONAL)`
        : `${member.name} (Cabin ${member.cabinNumber})`
    };
    setDestinationFaculty(facObj);
    setDestinationRoom(null);
    setActiveView('directions');
    setSidebarOpen(true);
    setSheetState('half');
    computeAndSetRoute({
      locId: bLoc?.locationId,
      roomObj: null,
      facultyObj: facObj,
      allowProvisionalDemo: isProvisional
    });
  };

  const handleSelectSearchItem = (item) => {
    setShowDropdown(false);
    setSearchQuery(item.title);
    if (item.type === 'room' && item.room) {
      if (item.location) {
        setSelectedLocation(item.location);
        if (item.location.latitude != null && item.location.longitude != null) {
          setFocusTarget({ lat: item.location.latitude, lon: item.location.longitude, zoom: 18, ts: Date.now() });
        }
      }
      setIndoorViewer({
        isOpen: true,
        buildingId: item.buildingId,
        floorId: item.floorId,
        roomId: item.roomId
      });
      return;
    }
    if (item.type === 'faculty' && item.faculty) {
      setFocusedFaculty(item.faculty);
      if (item.location) {
        setSelectedLocation(item.location);
        if (item.location.latitude != null && item.location.longitude != null) {
          setFocusTarget({ lat: item.location.latitude, lon: item.location.longitude, zoom: 18, ts: Date.now() });
        }
      }
      setActiveView('faculty');
      setSidebarOpen(true);
      setSheetState('half');
      return;
    }
    handleSelectLocation(item.location, item.title);
  };

  // Auto-advance turn-by-turn steps cleanly as real live GPS crosses each step waypoint
  useEffect(() => {
    if (
      !isNavigating ||
      isPaused ||
      !userPosition ||
      userPosition.accuracy > 35 ||
      !activeRoute?.instructions?.length
    ) {
      return;
    }
    const steps = activeRoute.instructions;
    if (currentStepIdx >= steps.length - 1) return;
    const currentStep = steps[currentStepIdx];
    const targetCoord = currentStep?.coordinate;
    if (!targetCoord || targetCoord.length < 2) return;

    const distToWaypoint = clientHaversineMeters(
      userPosition.latitude,
      userPosition.longitude,
      targetCoord[0],
      targetCoord[1]
    );

    if (distToWaypoint <= 14) {
      const nextIdx = currentStepIdx + 1;
      setCurrentStepIdx(nextIdx);
      const nextText = steps[nextIdx]?.instruction;
      if (nextText) speak(nextText);
    }
  }, [activeRoute, currentStepIdx, isNavigating, isPaused, speak, userPosition]);

  const offCampusInfo = useMemo(() => {
    if (!userPosition) return null;
    const dist = clientHaversineMeters(
      userPosition.latitude,
      userPosition.longitude,
      CAMPUS_CENTER[0],
      CAMPUS_CENTER[1]
    );
    if (dist <= 500) return null;
    return {
      distanceMeters: Math.round(dist),
      distanceKm: (dist / 1000).toFixed(1),
      externalOsmUrl: `https://www.openstreetmap.org/directions?from=${userPosition.latitude},${userPosition.longitude}&to=13.171714,77.536045#map=13/13.1717/77.5360`
    };
  }, [userPosition]);

  const handleFindNearestEssential = useCallback(
    async (essentialType, label) => {
      setFindingEssential(essentialType);
      setRouteError('');
      try {
        const useGpsStart = startMode === 'gps' && userPosition && !offCampusInfo;
        const res = await api.findNearestEssential({
          essentialType,
          startLocationId: useGpsStart ? undefined : manualStartId || 'university_entrance',
          startCoordinates: useGpsStart
            ? { latitude: userPosition.latitude, longitude: userPosition.longitude }
            : undefined,
          preferences,
          timeSlot: crowdTimeSlot
        });
        setWaypoints([]);
        setDestinationRoom(null);
        setDestinationFaculty(null);
        setSelectedLocation(res.winnerLocation);
        setDestinationId(res.winnerLocation.locationId);
        setActiveRoute(res.route);
        setCurrentStepIdx(0);
        setActiveView('directions');
        setSidebarOpen(true);
        setSheetState('half');
        const pendingNote = res.pendingNotes?.length
          ? ` (Note: ${res.pendingNotes[0]})`
          : '';
        showToast(
          `Nearest ${label}: ${res.winnerLocation.officialName} — ${formatDistance(res.route.totalDistanceMeters)}${pendingNote}`,
          res.pendingNotes?.length ? 'warning' : 'success'
        );
      } catch (err) {
        showToast(err.message, 'warning');
      } finally {
        setFindingEssential('');
      }
    },
    [crowdTimeSlot, manualStartId, offCampusInfo, preferences, showToast, startMode, userPosition]
  );

  const handleCalculateRoute = () => computeAndSetRoute();

  const handleSelectRouteOption = useCallback(
    (option) => {
      if (!option || !activeRoute) return;
      setActiveRoute((prev) =>
        prev
          ? {
              ...prev,
              ...option,
              alternativeRoutes: prev.alternativeRoutes
            }
          : prev
      );
      setCurrentStepIdx(0);
      showToast(
        `Switched to ${option.title} (${formatDistance(option.totalDistanceMeters)}, ~${option.estimatedMinutes} min)`,
        'info'
      );
    },
    [activeRoute, showToast]
  );

  const handleStartNavigation = () => {
    if (!activeRoute) return;
    setIsNavigating(true);
    setIsPaused(false);
    setCurrentStepIdx(0);
    setSheetState('collapsed');
    if (!isTrackingGps) startTracking();
    const first = activeRoute.instructions?.[0]?.instruction;
    if (first) speak(first);
  };

  const handleStepChange = (nextIdx) => {
    const steps = activeRoute?.instructions || [];
    const clamped = Math.max(0, Math.min(steps.length - 1, nextIdx));
    setCurrentStepIdx(clamped);
    if (steps[clamped]?.instruction) {
      speak(steps[clamped].instruction);
    }
  };

  const handleEndNavigation = () => {
    setIsNavigating(false);
    setIsPaused(false);
    setRerouteNotice('');
    stopSpeaking();
  };

  const handleLocateMe = () => {
    if (!isTrackingGps) {
      startTracking();
      showToast('Requesting browser GPS permission...', 'info');
    } else if (userPosition) {
      setFocusTarget({
        lat: userPosition.latitude,
        lon: userPosition.longitude,
        zoom: 18,
        ts: Date.now()
      });
    }
  };

  const handleAdminPlacement = async ({ lat, lon }) => {
    if (!placementMode) return;
    try {
      await api.adminUpdateLocation(placementMode.locationId, {
        latitude: lat,
        longitude: lon,
        markVerified: true,
        verificationMethod: 'Admin Map Pin Placement'
      });
      showToast(`Verified pin saved for ${placementMode.label} at ${lat}, ${lon}`, 'success');
      setPlacementMode(null);
      await loadCampusData();
      navigateToPage('admin');
    } catch (err) {
      showToast(`Failed to place pin: ${err.message}`, 'error');
    }
  };

  const destinationLocation = locations.find((l) => l.locationId === destinationId) || selectedLocation;

  const welcomeOverlay =
    welcomePhase !== 'done' ? (
      <WelcomeLoader
        isExiting={welcomePhase === 'exiting'}
        isReady={initialCampusLoaded}
        onSkip={dismissWelcome}
      />
    ) : null;

  if (currentPage === 'admin' || currentPage === 'surveyor') {
    return (
      <Suspense fallback={<WelcomeLoader isReady={false} />}>
        <AdminDashboard
          isOpen
          fullPage
          initialRole={currentPage === 'surveyor' ? 'surveyor' : 'admin'}
          onClose={() => {
            setAdminFacultyAssignTarget(null);
            api.adminMe().then((res) => setAdminSession(res.user)).catch(() => setAdminSession(null));
            navigateToPage('map');
          }}
          locations={locations}
          pathways={pathways}
          graphNodes={graphNodes}
          userPosition={userPosition}
          isTrackingGps={isTrackingGps}
          onRequestGps={startTracking}
          onDataChanged={loadCampusData}
          initialFacultyForCabin={adminFacultyAssignTarget}
          initialPathNodes={adminPathNodes}
          onStartPlacementMode={(locationId, label) => {
            navigateToPage('map');
            setPlacementMode({
              locationId,
              label,
              onCancel: () => {
                setPlacementMode(null);
                navigateToPage('admin');
              }
            });
          }}
          onStartNodePickMode={() => {
            let pickedFrom = null;
            navigateToPage('map');
            setNodePickMode({
              fromNode: null,
              onCancel: () => {
                setNodePickMode(null);
                navigateToPage('admin');
              },
              onPickNode: (node) => {
                if (!pickedFrom) {
                  pickedFrom = node;
                  setNodePickMode((prev) => (prev ? { ...prev, fromNode: node } : null));
                  showToast(`Start node selected: ${node.name}. Click second node on map.`, 'info');
                } else if (pickedFrom.nodeId === node.nodeId) {
                  showToast('Choose a different end node from the start node.', 'warning');
                } else {
                  const dist =
                    Math.round(
                      clientHaversineMeters(pickedFrom.latitude, pickedFrom.longitude, node.latitude, node.longitude) * 10
                    ) / 10;
                  setAdminPathNodes({
                    fromNode: pickedFrom.nodeId,
                    toNode: node.nodeId,
                    distanceMeters: dist,
                    ts: Date.now()
                  });
                  setNodePickMode(null);
                  navigateToPage('admin');
                }
              }
            });
          }}
        />
        {toast && <div className={`pm-toast ${toast.tone}`}>{toast.text}</div>}
        {welcomeOverlay}
      </Suspense>
    );
  }

  if (currentPage === 'login') {
    return (
      <Suspense fallback={<WelcomeLoader isReady={false} />}>
        <LoginPage
          campusUser={campusUser}
          onLoginSuccess={(user) => {
            setCampusUser(user);
            navigateToPage('map');
            showToast(`Welcome, ${user.displayName} (${user.role})`, 'success');
            if (user.buildingId) {
              const deptLoc = locations.find((l) => l.locationId === user.buildingId);
              if (deptLoc) {
                setSelectedLocation(deptLoc);
                setDestinationId(deptLoc.locationId);
              }
            }
          }}
          onContinueAsVisitor={(resetToVisitor = true) => {
            if (resetToVisitor && campusUser) {
              handleLogoutToVisitor();
            }
            navigateToPage('map');
          }}
          onOpenAdminLogin={() => {
            navigateToPage('admin');
          }}
          onOpenReviews={() => setShowReviewModal(true)}
          reviewStats={reviewStats}
        />
        <ReviewModal
          isOpen={showReviewModal}
          onClose={() => setShowReviewModal(false)}
          campusUser={campusUser}
          onStatsUpdated={setReviewStats}
        />

        <CampusPulseModal
          isOpen={showPulseModal}
          onClose={() => setShowPulseModal(false)}
          crowdTimeSlot={crowdTimeSlot}
          userPosition={userPosition}
          selectedLocation={selectedLocation}
          socketConnected={socketConnected}
          onStartFromGate={(gateId) => {
            setStartMode('manual');
            setManualStartId(gateId);
            setActiveView('directions');
            setSidebarOpen(true);
            setSheetState('half');
            showToast('Starting point updated to selected campus gate.', 'info');
          }}
          onRouteToLocation={(loc) => handleOpenDirectionsTo(loc)}
        />

        <QrScannerModal
          isOpen={showQrScanner}
          onClose={() => setShowQrScanner(false)}
          locations={mappedLocations}
          onScannedStartLocation={(loc) => {
            setStartMode('manual');
            setManualStartId(loc.locationId);
            setSelectedLocation(loc);
            setActiveView('directions');
            setSidebarOpen(true);
            setSheetState('half');
            if (loc.latitude != null && loc.longitude != null) {
              setFocusTarget({ lat: loc.latitude, lon: loc.longitude, zoom: 18, ts: Date.now() });
            }
            showToast(`QR Checked In! Starting point set to ${loc.officialName}.`, 'success');
          }}
          onScannedDestination={(parsed) => {
            setIndoorViewer({
              isOpen: true,
              buildingId: parsed.buildingId,
              floorId: parsed.floorId || null,
              roomId: parsed.roomId || null
            });
          }}
        />
        <WalkingAvatar
          campusUser={campusUser}
          stepSummary={stepSummary}
          activeRoute={activeRoute}
          isLoginPage={true}
        />
        {welcomeOverlay}
      </Suspense>
    );
  }

  const hasMobileRouteBar = !isNavigating && Boolean(activeRoute) && sheetState === 'collapsed';
  const hasMobileSheetOpen = !isNavigating && sheetState !== 'collapsed';

  return (
    <div className={`pm-shell ${hasMobileRouteBar ? 'has-mobile-route-bar' : ''} ${hasMobileSheetOpen ? 'mobile-sheet-open' : ''}`}>
      {/* FULL-SCREEN INTERACTIVE CAMPUS MAP */}
      <CampusMap
        locations={filteredDirectory}
        overlays={overlays}
        pathways={pathways}
        selectedLocation={selectedLocation}
        onSelectLocation={(loc) => handleSelectLocation(loc)}
        activeRoute={activeRoute}
        userPosition={userPosition}
        isTrackingGps={isTrackingGps}
        onLocateMe={handleLocateMe}
        focusTarget={focusTarget}
        sharedPeerLocation={sharedPeerLocation}
        placementMode={placementMode}
        onPlacementClick={handleAdminPlacement}
        graphNodes={graphNodes}
        nodePickMode={nodePickMode}
        previewCoord={previewCoord}
        crowdAdvisory={crowdAdvisory}
        showCrowdOverlay={showCrowdOverlay}
        onToggleCrowdOverlay={setShowCrowdOverlay}
        onSelectRouteOption={handleSelectRouteOption}
      />

      {/* ACTIVE TURN-BY-TURN HUD */}
      {isNavigating && activeRoute && (
        <TurnByTurnHUD
          activeRoute={activeRoute}
          destinationName={
            destinationFaculty?.label ||
            destinationRoom?.label ||
            destinationLocation?.officialName ||
            'Destination'
          }
          currentStepIdx={currentStepIdx}
          isPaused={isPaused}
          isRecalculating={isRecalculating}
          rerouteNotice={rerouteNotice}
          voiceEnabled={voiceEnabled}
          onToggleVoice={() => setVoiceEnabled((v) => !v)}
          onNextStep={() => handleStepChange(currentStepIdx + 1)}
          onPrevStep={() => handleStepChange(currentStepIdx - 1)}
          onTogglePause={() => setIsPaused((p) => !p)}
          onOpenIndoorRoute={(route) =>
            setIndoorViewer({
              isOpen: true,
              buildingId: route.targetBuildingId || destinationLocation?.locationId,
              floorId: route.targetFloorId || null,
              roomId: route.targetRoom?.roomId || null
            })
          }
          onLogRouteWalk={(route) =>
            handleLogWalk({
              distanceMeters: route.totalDistanceMeters,
              label: `${route.title || 'Campus Route'} → ${route.destination?.officialName || destinationLocation?.officialName || 'Destination'}`,
              source: 'route'
            })
          }
          onEndNavigation={handleEndNavigation}
        />
      )}

      {/* TOP FLOATING SEARCH & CATEGORY BAR (Visible when not in full HUD mode) */}
      {!isNavigating && (
        <div className={`pm-floating-search-wrap ${sidebarOpen ? 'sidebar-shifted' : ''}`}>
          <div className="pm-search-bar">
            <button
              type="button"
              className="pm-icon-ghost"
              title="Toggle Panel"
              onClick={() => {
                setSidebarOpen((s) => !s);
                setSheetState((prev) => (prev === 'collapsed' ? 'half' : 'collapsed'));
              }}
            >
              <Menu size={20} />
            </button>
            <Search size={18} className="pm-search-ico" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Where to on campus? (MCA, library, Dr...)"
              value={searchQuery}
              onFocus={() => setShowDropdown(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setShowDropdown(true);
              }}
            />
            {searchQuery && (
              <button
                type="button"
                className="pm-icon-ghost"
                onClick={() => {
                  setSearchQuery('');
                  setSearchResults([]);
                }}
              >
                <X size={17} />
              </button>
            )}
            {voiceSearchSupported && (
              <button
                type="button"
                className={`pm-icon-ghost pm-mic-btn ${voiceSearchListening ? 'listening' : ''}`}
                title={voiceSearchListening ? 'Stop listening' : 'Voice search campus'}
                aria-label="Voice search"
                onClick={toggleVoiceSearch}
              >
                {voiceSearchListening ? <MicOff size={17} /> : <Mic size={17} />}
              </button>
            )}
            <button
              type="button"
              className="pm-icon-ghost"
              title="Scan Campus QR to set Starting Point"
              aria-label="Scan Campus QR Code"
              onClick={() => setShowQrScanner(true)}
            >
              <QrCode size={17} />
            </button>
            <button
              type="button"
              className="pm-dir-quick-btn"
              title="Directions"
              onClick={() => {
                setActiveView('directions');
                setSidebarOpen(true);
                setSheetState('half');
              }}
            >
              <Navigation size={18} />
            </button>
          </div>

          {/* Search Autocomplete Dropdown */}
          {showDropdown && searchResults.length > 0 && (
            <div className="pm-autocomplete-list">
              {searchResults.map((item) => (
                <button
                  key={`${item.type}-${item.id}`}
                  type="button"
                  className="pm-autocomplete-item"
                  onClick={() => handleSelectSearchItem(item)}
                >
                  <MapPin size={17} className="pm-ac-pin" />
                  <div className="pm-ac-text">
                    <strong>{item.title}</strong>
                    <span>{item.subtitle}</span>
                  </div>
                  <span className="pm-ac-badge">{item.badge}</span>
                </button>
              ))}
            </div>
          )}

          {/* Category Quick Filter Strip */}
          <div className="pm-category-strip">
            {QUICK_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`pm-cat-chip ${selectedCategory === cat ? 'active' : ''}`}
                onClick={() => setSelectedCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* LEFT SIDEBAR (Desktop) / 3-STATE BOTTOM SHEET (Mobile/Tablet) */}
      {!isNavigating && (
        <aside className={`pm-sidebar ${sidebarOpen ? 'open' : 'collapsed'} sheet-${sheetState}`}>
          {/* Google Maps-style Desktop Collapse/Expand Edge Handle */}
          <button
            type="button"
            className="pm-desktop-collapse-tab"
            title={sidebarOpen ? 'Collapse side panel' : 'Expand side panel'}
            onClick={() => setSidebarOpen((s) => !s)}
          >
            {sidebarOpen ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
          </button>

          {/* 3-State Mobile Bottom Sheet Grabber (tap or swipe collapsed <-> half <-> full) */}
          <div
            className="pm-sheet-grabber-wrap"
            onTouchStart={(e) => {
              sheetTouchStartYRef.current = e.touches?.[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              const startY = sheetTouchStartYRef.current;
              const endY = e.changedTouches?.[0]?.clientY;
              sheetTouchStartYRef.current = null;
              if (startY == null || endY == null) return;
              const delta = endY - startY;
              if (delta < -32) {
                setSheetState((prev) => (prev === 'collapsed' ? 'half' : 'full'));
              } else if (delta > 32) {
                setSheetState((prev) => (prev === 'full' ? 'half' : 'collapsed'));
              }
            }}
          >
            <button
              type="button"
              className="pm-sheet-grabber"
              onClick={() =>
                setSheetState((prev) =>
                  prev === 'collapsed' ? 'half' : prev === 'half' ? 'full' : 'collapsed'
                )
              }
            >
              <span className="pm-grab-pill" />
              <span className="pm-grab-label">
                {sheetState === 'collapsed' ? (
                  <>Explore Campus & Faculty <ChevronUp size={15} /></>
                ) : sheetState === 'half' ? (
                  <>Expand Full Panel <ChevronUp size={15} /></>
                ) : (
                  <>Minimize Panel <ChevronDown size={15} /></>
                )}
              </span>
            </button>
            {sheetState !== 'collapsed' && (
              <button
                type="button"
                className="pm-sheet-close-pill"
                title="Collapse to map view"
                onClick={() => setSheetState('collapsed')}
              >
                Map
              </button>
            )}
          </div>

          {/* Branding Header + 3-Role Switcher (Visitor / Faculty / Student) */}
          <div className="pm-brand-bar">
            <div className="pm-brand-logo">
              <Compass size={22} />
              <div>
                <div className="pm-brand-name">Presidency Maps</div>
                <div className="pm-brand-tag">Explore Campus. Find Your Way. Navigate Smarter.</div>
              </div>
            </div>
            <div className="pm-role-bar">
              <div className="pm-role-status">
                <span className={`pm-role-dot ${campusUser?.role || 'visitor'}`} />
                {campusUser ? (
                  <span>
                    <strong>{campusUser.displayName}</strong> ({campusUser.role === 'faculty' ? 'Faculty' : 'Student'} • {campusUser.idNumber})
                  </span>
                ) : (
                  <span>
                    <strong>Visitor Mode</strong> (No login required)
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 4, flexShrink: 0, alignItems: 'center' }}>
                <button
                  type="button"
                  className={`pm-live-pill ${socketConnected ? 'online' : 'offline'}`}
                  onClick={() => setShowPulseModal(true)}
                  title="Open Live Campus Pulse, Gates & Step Leaderboard"
                >
                  <span className="pm-live-dot" />
                  Pulse
                </button>
                <button
                  type="button"
                  className="pm-role-switch-btn"
                  onClick={() => navigateToPage('login')}
                >
                  {campusUser ? 'Switch' : 'Login'}
                </button>
                {campusUser && (
                  <button
                    type="button"
                    className="pm-role-switch-btn muted"
                    onClick={handleLogoutToVisitor}
                  >
                    Logout
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Desktop Navigation Rail Tabs */}
          <div className="pm-nav-tabs">
            <button
              type="button"
              className={activeView === 'explore' ? 'active' : ''}
              onClick={() => setActiveView('explore')}
            >
              <MapPin size={14} /> Explore
            </button>
            <button
              type="button"
              className={activeView === 'directions' ? 'active' : ''}
              onClick={() => setActiveView('directions')}
            >
              <Navigation size={14} /> Route
            </button>
            <button
              type="button"
              className={activeView === 'faculty' ? 'active' : ''}
              onClick={() => setActiveView('faculty')}
            >
              <Users size={14} /> Faculty
            </button>
            <button
              type="button"
              className={activeView === 'saved' ? 'active' : ''}
              onClick={() => setActiveView('saved')}
            >
              <Bookmark size={14} /> Saved
            </button>
            <button
              type="button"
              className={activeView === 'nearby' ? 'active' : ''}
              onClick={() => setActiveView('nearby')}
            >
              <Clock size={14} /> Nearby
            </button>
          </div>

          {/* Sidebar Body */}
          <div className="pm-sidebar-content" ref={sidebarScrollRef}>
            {/* Compact Real-Time GPS & Steps Strip (auto-tucked on mobile when viewing Faculty/Saved/Nearby) */}
            <div className={`pm-gps-steps-wrap ${activeView === 'explore' || activeView === 'directions' ? 'show-mobile' : 'hide-mobile-aux'}`}>
              <div className="pm-gps-card compact">
                <div className="pm-gps-top">
                  <button
                    type="button"
                    className="pm-gps-title-btn"
                    onClick={() => setShowGpsDetails((v) => !v)}
                    title="Toggle GPS coordinate details"
                  >
                    <Crosshair size={14} />
                    <span>
                      {userPosition
                        ? `GPS Live (±${userPosition.accuracy}m)`
                        : gpsError
                          ? 'GPS Blocked (Manual Start Active)'
                          : 'GPS Off • Default: Main Entrance'}
                    </span>
                  </button>
                  {isTrackingGps ? (
                    <button type="button" className="pm-btn-danger-xs" onClick={stopTracking}>
                      <StopCircle size={13} /> Stop
                    </button>
                  ) : (
                    <button type="button" className="pm-btn-primary-xs" onClick={startTracking}>
                      Enable GPS
                    </button>
                  )}
                </div>

                {(showGpsDetails || Boolean(gpsError) || (userPosition && showGpsDetails)) &&
                  positionBlock(userPosition, gpsStatus, gpsError, poorAccuracy, clearGpsError)}
              </div>

              {/* Daily Walking Steps & Customizable Goal Card (Default: 10,000 steps) */}
              <DailyStepTracker
                stepSummary={stepSummary}
                campusUser={campusUser}
                isTrackingGps={isTrackingGps}
                onSaveTarget={handleSaveStepTarget}
              />
            </div>

            {activeView === 'explore' && selectedLocation && (
              <DestinationCard
                location={selectedLocation}
                isFavorite={favorites.includes(selectedLocation.locationId)}
                onToggleFavorite={toggleFavorite}
                onDirections={handleOpenDirectionsTo}
                onOpenIndoor={(bId, fId, rId) =>
                  setIndoorViewer({ isOpen: true, buildingId: bId, floorId: fId, roomId: rId })
                }
                onClose={() => setSelectedLocation(null)}
                onSelectNearby={(id) => {
                  const found = locations.find((l) => l.locationId === id);
                  if (found) handleSelectLocation(found);
                }}
                onReportIssue={() => setShowReportModal(true)}
                refreshTrigger={photoRefreshTick}
              />
            )}

            {activeView === 'explore' && !selectedLocation && (
              <div className="pm-directory-list">
                <div className="pm-quick-jumps scrollable" aria-label="Quick campus shortcuts and nearest facilities">
                  {[
                    { kind: 'ess', type: 'restroom', label: 'Nearest Restroom' },
                    { kind: 'ess', type: 'dining', label: 'Nearest Food' },
                    { kind: 'ess', type: 'atm_fees', label: 'ATM / Fees' },
                    { kind: 'ess', type: 'gate', label: 'Exit Gate' },
                    { kind: 'ess', type: 'parking', label: 'Parking' },
                    { kind: 'loc', id: 'school_of_management', label: 'SOM / MCA' },
                    { kind: 'loc', id: 'central_library', label: 'Library' },
                    { kind: 'loc', id: 'l_block', label: 'L Block' },
                    { kind: 'loc', id: 'auditorium', label: 'Auditorium' }
                  ].map((item) => {
                    if (item.kind === 'ess') {
                      return (
                        <button
                          key={`ess-${item.type}`}
                          type="button"
                          className="pm-essential-chip"
                          disabled={findingEssential === item.type}
                          onClick={() => handleFindNearestEssential(item.type, item.label)}
                        >
                          {findingEssential === item.type ? 'Finding...' : item.label}
                        </button>
                      );
                    }
                    const target = locations.find((l) => l.locationId === item.id);
                    if (!target) return null;
                    return (
                      <button
                        key={`qj-${item.id}`}
                        type="button"
                        className="pm-quick-jump-chip"
                        onClick={() => handleSelectLocation(target)}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                <div className="pm-section-head">
                  <span>Campus Directory ({filteredDirectory.length})</span>
                  <button
                    type="button"
                    className="pm-btn-secondary pm-btn-sm"
                    onClick={() =>
                      setIndoorViewer({
                        isOpen: true,
                        buildingId: 'school_of_management',
                        floorId: null,
                        roomId: null
                      })
                    }
                  >
                    <Layers size={13} /> Indoor Maps
                  </button>
                </div>
                {filteredDirectory.map((loc) => (
                  <button
                    key={loc.locationId}
                    type="button"
                    className="pm-dir-item"
                    onClick={() => handleSelectLocation(loc)}
                  >
                    <div>
                      <strong>{loc.officialName}</strong>
                      <div className="pm-sub-meta">
                        {loc.category} • {loc.provenance?.verificationStatus}
                      </div>
                    </div>
                    <span className="pm-dir-arrow">→</span>
                  </button>
                ))}
              </div>
            )}

            {activeView === 'directions' && (
              <DirectionsPanel
                mappedLocations={mappedLocations}
                departments={departments}
                roomsList={roomsList}
                startMode={startMode}
                setStartMode={setStartMode}
                manualStartId={manualStartId}
                setManualStartId={setManualStartId}
                destinationId={destinationId}
                setDestinationId={setDestinationId}
                waypoints={waypoints}
                onAddWaypoint={() => setWaypoints((prev) => (prev.length < 4 ? [...prev, ''] : prev))}
                onUpdateWaypoint={(idx, val) =>
                  setWaypoints((prev) => prev.map((item, i) => (i === idx ? val : item)))
                }
                onRemoveWaypoint={(idx) =>
                  setWaypoints((prev) => prev.filter((_, i) => i !== idx))
                }
                onMoveStop={(idx, delta) => {
                  const combined = [...waypoints, destinationId];
                  const nextIdx = idx + delta;
                  if (idx < 0 || idx >= combined.length || nextIdx < 0 || nextIdx >= combined.length) return;
                  const copy = [...combined];
                  const tmp = copy[idx];
                  copy[idx] = copy[nextIdx];
                  copy[nextIdx] = tmp;
                  setWaypoints(copy.slice(0, -1));
                  setDestinationId(copy[copy.length - 1] || '');
                }}
                optimizeStopOrder={optimizeStopOrder}
                onToggleOptimizeStopOrder={setOptimizeStopOrder}
                onOpenQrScanner={() => setShowQrScanner(true)}
                indoorTargetLabel={destinationFaculty?.label || destinationRoom?.label || null}
                onClearIndoorTarget={() => {
                  setDestinationRoom(null);
                  setDestinationFaculty(null);
                }}
                onOpenIndoorRoute={(route) =>
                  setIndoorViewer({
                    isOpen: true,
                    buildingId: route.targetBuildingId || destinationLocation?.locationId,
                    floorId: route.targetFloorId || null,
                    roomId: route.targetRoom?.roomId || null
                  })
                }
                preferences={preferences}
                setPreferences={setPreferences}
                crowdTimeSlot={crowdTimeSlot}
                onChangeCrowdTimeSlot={(slot) => {
                  setCrowdTimeSlot(slot);
                  if (activeRoute) {
                    computeAndSetRoute({ timeSlotOverride: slot });
                  }
                }}
                crowdAdvisory={crowdAdvisory}
                showCrowdOverlay={showCrowdOverlay}
                onToggleCrowdOverlay={setShowCrowdOverlay}
                onRelocateAvoidCrowds={() => {
                  const nextPrefs = { ...preferences, avoidCrowds: true };
                  setPreferences(nextPrefs);
                  setShowCrowdOverlay(true);
                  computeAndSetRoute({ preferencesOverride: nextPrefs });
                }}
                onSelectRouteOption={handleSelectRouteOption}
                onLogRouteWalk={(route) =>
                  handleLogWalk({
                    distanceMeters: route.totalDistanceMeters,
                    label: `${route.title || 'Campus Route'} → ${route.destination?.officialName || destinationLocation?.officialName || 'Destination'}`,
                    source: 'route'
                  })
                }
                userPosition={userPosition}
                gpsStatus={gpsStatus}
                poorAccuracy={poorAccuracy}
                offCampusInfo={offCampusInfo}
                activeRoute={activeRoute}
                routeError={routeError}
                calculating={calculatingRoute}
                onCalculateRoute={handleCalculateRoute}
                onStartNavigation={handleStartNavigation}
                isPreviewing={isPreviewing}
                onTogglePreview={() => setIsPreviewing((p) => !p)}
                onRequestGps={startTracking}
                onFallbackToManualStart={() => {
                  clearGpsError();
                  setStartMode('manual');
                  setManualStartId('university_entrance');
                  setRouteError('');
                  computeAndSetRoute({ startModeOverride: 'manual' });
                }}
                onClearRoute={() => {
                  setActiveRoute(null);
                  setDestinationRoom(null);
                  setDestinationFaculty(null);
                  setRouteError('');
                }}
              />
            )}

            {activeView === 'faculty' && (
              <Suspense fallback={<div className="pm-inline-notice">Loading faculty directory...</div>}>
                <FacultyDirectory
                  adminSession={adminSession}
                  focusedFaculty={focusedFaculty}
                  onClearFocusedFaculty={() => setFocusedFaculty(null)}
                  onViewOnMap={handleViewFacultyOnMap}
                  onNavigateToFaculty={handleNavigateToFaculty}
                  onInspectFloor={(bId, fId, rId) =>
                    setIndoorViewer({ isOpen: true, buildingId: bId, floorId: fId, roomId: rId })
                  }
                  onOpenAdminCabinAssign={(member) => {
                    setAdminFacultyAssignTarget(member);
                    navigateToPage('admin');
                  }}
                />
              </Suspense>
            )}

            {activeView === 'saved' && (
              <div className="pm-directory-list">
                <div className="pm-essential-bar">
                  <div className="pm-essential-title">Quick Find Nearest (Dijkstra Walk):</div>
                  <div className="pm-essential-chips">
                    {[
                      { type: 'restroom', label: 'Restroom' },
                      { type: 'dining', label: 'Food / Café' },
                      { type: 'atm_fees', label: 'ATM / Fees' },
                      { type: 'gate', label: 'Exit Gate' },
                      { type: 'parking', label: 'Parking' },
                      { type: 'health', label: 'Health / Help' }
                    ].map((ess) => (
                      <button
                        key={ess.type}
                        type="button"
                        className="pm-essential-chip"
                        disabled={findingEssential === ess.type}
                        onClick={() => handleFindNearestEssential(ess.type, ess.label)}
                      >
                        {findingEssential === ess.type ? 'Finding...' : ess.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="pm-section-head"><span>Saved Places</span></div>
                {favorites.length === 0 ? (
                  <p className="pm-empty-text">Save buildings from their detail card for quick navigation.</p>
                ) : (
                  favorites.map((id) => {
                    const loc = locations.find((l) => l.locationId === id);
                    if (!loc) return null;
                    return (
                      <button
                        key={id}
                        type="button"
                        className="pm-dir-item"
                        onClick={() => handleSelectLocation(loc)}
                      >
                        <div>
                          <strong>{loc.officialName}</strong>
                          <div className="pm-sub-meta">{loc.category}</div>
                        </div>
                        <span>→</span>
                      </button>
                    );
                  })
                )}

                <div className="pm-section-head" style={{ marginTop: 16 }}><span>Recent Destinations</span></div>
                {recents.length === 0 ? (
                  <p className="pm-empty-text">Your recently viewed campus locations appear here.</p>
                ) : (
                  recents.map((id) => {
                    const loc = locations.find((l) => l.locationId === id);
                    if (!loc) return null;
                    return (
                      <button
                        key={`rec-${id}`}
                        type="button"
                        className="pm-dir-item"
                        onClick={() => handleSelectLocation(loc)}
                      >
                        <div>
                          <strong>{loc.officialName}</strong>
                          <div className="pm-sub-meta">{loc.category}</div>
                        </div>
                        <span>→</span>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {activeView === 'nearby' && (
              <div className="pm-directory-list">
                <div className="pm-essential-bar">
                  <div className="pm-essential-title">Quick Find Nearest (Dijkstra Walk):</div>
                  <div className="pm-essential-chips">
                    {[
                      { type: 'restroom', label: 'Restroom' },
                      { type: 'dining', label: 'Food / Café' },
                      { type: 'atm_fees', label: 'ATM / Fees' },
                      { type: 'gate', label: 'Exit Gate' },
                      { type: 'parking', label: 'Parking' },
                      { type: 'health', label: 'Health / Help' }
                    ].map((ess) => (
                      <button
                        key={ess.type}
                        type="button"
                        className="pm-essential-chip"
                        disabled={findingEssential === ess.type}
                        onClick={() => handleFindNearestEssential(ess.type, ess.label)}
                      >
                        {findingEssential === ess.type ? 'Finding...' : ess.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="pm-section-head">
                  <span>Nearby Facilities</span>
                  <small>{userPosition ? 'From Live GPS' : 'From Campus Center'}</small>
                </div>
                {nearbyList.map((loc) => (
                  <button
                    key={loc.locationId}
                    type="button"
                    className="pm-dir-item"
                    onClick={() => handleSelectLocation(loc)}
                  >
                    <div>
                      <strong>{loc.officialName}</strong>
                      <div className="pm-sub-meta">{loc.category}</div>
                    </div>
                    <span className="pm-dist-badge">{formatDistance(loc.distanceMeters)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Sidebar Footer Quick Actions */}
          <div className="pm-sidebar-footer">
            <button type="button" className="pm-footer-btn" onClick={() => setShowPulseModal(true)}>
              <Activity size={15} color={socketConnected ? '#16a34a' : '#d97706'} /> Pulse
            </button>
            <button type="button" className="pm-footer-btn" onClick={() => setShowSharingModal(true)}>
              <Share2 size={15} /> {activeShare ? 'Sharing Live' : 'Share'}
            </button>
            <button type="button" className="pm-footer-btn" onClick={() => setShowReportModal(true)}>
              <AlertTriangle size={15} /> Report
            </button>
            <button
              type="button"
              className="pm-footer-btn"
              onClick={() => setShowReviewModal(true)}
              title="Rate your experience"
            >
              <Star size={15} fill={reviewStats.averageRating > 0 ? '#f59e0b' : 'none'} color="#f59e0b" />
              {reviewStats.averageRating > 0 ? ` ${reviewStats.averageRating.toFixed(1)}` : ' Rate'}
            </button>
            <button
              type="button"
              className="pm-footer-btn"
              onClick={() => {
                setAdminFacultyAssignTarget(null);
                navigateToPage('admin');
              }}
              title="Open Dedicated Admin & Field Surveyor Console (/admin)"
            >
              <Shield size={15} /> Admin
            </button>
          </div>
        </aside>
      )}

      {/* MOBILE / TABLET PERSISTENT BOTTOM NAVIGATION BAR */}
      {!isNavigating && (
        <nav className="pm-mobile-bottom-nav" aria-label="Mobile Campus Navigation">
          {[
            { id: 'explore', label: 'Explore', Icon: MapPin },
            { id: 'directions', label: 'Route', Icon: Navigation },
            { id: 'faculty', label: 'Faculty', Icon: Users },
            { id: 'saved', label: 'Saved', Icon: Bookmark },
            { id: 'nearby', label: 'Nearby', Icon: Clock }
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={activeView === id && sheetState !== 'collapsed' ? 'active' : ''}
              onClick={() => {
                if (activeView === id) {
                  setSheetState((prev) => (prev === 'collapsed' ? (id === 'faculty' ? 'full' : 'half') : 'collapsed'));
                } else {
                  setActiveView(id);
                  setSheetState(id === 'faculty' ? 'full' : 'half');
                }
              }}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      )}

      {/* BOTTOM FLOATING ROUTE CARD (Google Maps style quick summary when route ready) */}
      {!isNavigating && activeRoute && (
        <div className={`pm-bottom-nav-card ${sidebarOpen ? 'shifted' : ''} ${sheetState !== 'collapsed' ? 'hide-on-mobile-sheet' : ''}`}>
          <div className="pm-bnc-info">
            <div className="pm-bnc-dest">
              {activeRoute.isMultiStop && activeRoute.stopsMeta?.length > 0
                ? `${activeRoute.stopsMeta.length}-Stop Walk → ${activeRoute.stopsMeta[activeRoute.stopsMeta.length - 1].label}`
                : destinationFaculty?.label ||
                  destinationRoom?.label ||
                  activeRoute.destination?.officialName ||
                  destinationLocation?.officialName ||
                  'Route Ready'}
            </div>
            <div className="pm-bnc-meta">
              <strong>{activeRoute.estimatedMinutes} min</strong> ({formatDistance(activeRoute.totalDistanceMeters)}) •{' '}
              {activeRoute.isProvisionalRoute
                ? 'PROVISIONAL DEMO'
                : activeRoute.isMultiLevel
                  ? 'Multi-Level Dijkstra'
                  : 'Dijkstra Shortest Path'}
            </div>
          </div>
          {activeRoute.isMultiLevel && (
            <button
              type="button"
              className="pm-btn-secondary"
              onClick={() =>
                setIndoorViewer({
                  isOpen: true,
                  buildingId: activeRoute.targetBuildingId || destinationLocation?.locationId,
                  floorId: activeRoute.targetFloorId || null,
                  roomId: activeRoute.targetRoom?.roomId || null
                })
              }
            >
              <Layers size={15} /> Floor Plan
            </button>
          )}
          <button type="button" className="pm-btn-go" onClick={handleStartNavigation}>
            <Navigation size={16} /> Start Navigation
          </button>
        </div>
      )}

      {/* TOAST NOTIFICATION */}
      {toast && <div className={`pm-toast ${toast.tone}`}>{toast.text}</div>}

      {/* PROVISIONAL CABIN DEMO NAVIGATION CONFIRMATION MODAL */}
      {pendingProvisionalFaculty && (
        <div className="pm-modal-backdrop" onClick={() => setPendingProvisionalFaculty(null)}>
          <div className="pm-modal pm-provisional-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pm-modal-header">
              <div className="pm-modal-title">
                <AlertTriangle size={18} color="#b06000" /> Provisional Demo Location Notice
              </div>
              <button
                type="button"
                className="pm-icon-ghost"
                onClick={() => setPendingProvisionalFaculty(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="pm-modal-body">
              <div className="pm-provisional-banner" style={{ marginBottom: 12 }}>
                <strong>PROVISIONAL — NOT VERIFIED</strong>
                <div>
                  This cabin location is a clearly labelled demo faculty-room zone for project demonstration until
                  confirmed through an official university directory or authorized campus survey.
                </div>
              </div>
              <div className="pm-prov-details">
                <div><span>Faculty:</span> <strong>{pendingProvisionalFaculty.name}</strong></div>
                <div><span>Designation:</span> <strong>{pendingProvisionalFaculty.designation || 'Faculty'}</strong></div>
                <div><span>School:</span> <strong>{pendingProvisionalFaculty.school}</strong></div>
                <div><span>Demo Zone / Building:</span> <strong>{pendingProvisionalFaculty.building?.officialName || pendingProvisionalFaculty.buildingId}</strong></div>
                <div><span>Floor:</span> <strong>{pendingProvisionalFaculty.floor?.floorName || pendingProvisionalFaculty.floorId}</strong></div>
                <div><span>Provisional Cabin ID:</span> <code>{pendingProvisionalFaculty.cabinNumber}</code></div>
              </div>
              <div className="pm-prov-actions">
                <button
                  type="button"
                  className="pm-btn-secondary"
                  onClick={() => setPendingProvisionalFaculty(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="pm-btn-primary"
                  onClick={() => {
                    const target = pendingProvisionalFaculty;
                    setPendingProvisionalFaculty(null);
                    handleNavigateToFaculty(target, true);
                  }}
                >
                  <Navigation size={15} /> Proceed with Provisional Demo Route
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CAMPUS CHATBOT ASSISTANT */}
      {!isNavigating && (
        <CampusChatbot
          userPosition={userPosition}
          manualStartId={manualStartId}
          onApplyRouteAction={(action) => {
            if (action.startLocationId) {
              setStartMode('manual');
              setManualStartId(action.startLocationId);
            }
            if (action.destinationLocationId) setDestinationId(action.destinationLocationId);
            setDestinationRoom(action.destinationRoom || null);
            setDestinationFaculty(null);
            if (action.preferences) setPreferences((prev) => ({ ...prev, ...action.preferences }));
            if (action.route) {
              setActiveRoute(action.route);
              setCurrentStepIdx(0);
              setRouteError('');
              if (action.route.destination) setSelectedLocation(action.route.destination);
            }
            setActiveView('directions');
            setSidebarOpen(true);
            setSheetState('half');
          }}
          onSelectLocation={(loc, openDirections = false) => {
            if (openDirections) {
              handleOpenDirectionsTo(loc);
            } else {
              handleSelectLocation(loc);
            }
          }}
          onOpenFloorPlan={(buildingId, floorId, roomId) =>
            setIndoorViewer({ isOpen: true, buildingId, floorId, roomId: roomId || null })
          }
          onNavigateToRoom={handleNavigateToRoom}
          onViewFacultyOnMap={handleViewFacultyOnMap}
          onNavigateToFaculty={(member) => handleNavigateToFaculty(member, false)}
          onOpenTab={(tabName) => {
            setActiveView(tabName);
            setSidebarOpen(true);
            setSheetState('half');
          }}
          onShowCrowdOverlay={(slot) => {
            setCrowdTimeSlot(slot || 'auto');
            setShowCrowdOverlay(true);
            setActiveView('directions');
            setSidebarOpen(true);
            setSheetState('half');
          }}
        />
      )}

      {/* MODALS */}
      <Suspense fallback={null}>
        {indoorViewer.isOpen && (
          <IndoorFloorViewer
            buildingId={indoorViewer.buildingId}
            initialFloorId={indoorViewer.floorId}
            highlightRoomId={indoorViewer.roomId}
            activeRoute={activeRoute}
            adminSession={adminSession}
            onClose={() => setIndoorViewer((v) => ({ ...v, isOpen: false }))}
            onNavigateToRoom={handleNavigateToRoom}
            onSurveyUpdated={loadCampusData}
          />
        )}

        <LiveSharingModal
          isOpen={showSharingModal}
          onClose={() => setShowSharingModal(false)}
          activeShare={activeShare}
          onStartShare={(session) => {
            setActiveShare(session);
            if (!isTrackingGps) startTracking();
          }}
          onStopShare={async () => {
            if (activeShare) {
              await api.stopSharingSession(activeShare.shareId);
              shareSocketRef.current?.emit('sharing:stop', { shareId: activeShare.shareId });
              setActiveShare(null);
            }
          }}
          watchingShareId={watchingShareId}
          sharedPeerLocation={sharedPeerLocation}
          onWatchShare={(id) => setWatchingShareId(id)}
          onStopWatching={() => {
            setWatchingShareId('');
            setSharedPeerLocation(null);
          }}
          userPosition={userPosition}
        />

        <ReportIssueModal
          isOpen={showReportModal}
          onClose={() => setShowReportModal(false)}
          targetLocation={selectedLocation}
          pathways={pathways}
          userPosition={userPosition}
        />

        <ReviewModal
          isOpen={showReviewModal}
          onClose={() => setShowReviewModal(false)}
          campusUser={campusUser}
          onStatsUpdated={setReviewStats}
        />

        <CampusPulseModal
          isOpen={showPulseModal}
          onClose={() => setShowPulseModal(false)}
          crowdTimeSlot={crowdTimeSlot}
          userPosition={userPosition}
          selectedLocation={selectedLocation}
          socketConnected={socketConnected}
          onStartFromGate={(gateId) => {
            setStartMode('manual');
            setManualStartId(gateId);
            setActiveView('directions');
            setSidebarOpen(true);
            setSheetState('half');
            showToast('Starting point updated to selected campus gate.', 'info');
          }}
          onRouteToLocation={(loc) => handleOpenDirectionsTo(loc)}
        />

        <QrScannerModal
          isOpen={showQrScanner}
          onClose={() => setShowQrScanner(false)}
          locations={mappedLocations}
          onScannedStartLocation={(loc) => {
            setStartMode('manual');
            setManualStartId(loc.locationId);
            setSelectedLocation(loc);
            setActiveView('directions');
            setSidebarOpen(true);
            setSheetState('half');
            if (loc.latitude != null && loc.longitude != null) {
              setFocusTarget({ lat: loc.latitude, lon: loc.longitude, zoom: 18, ts: Date.now() });
            }
            showToast(`QR Checked In! Starting point set to ${loc.officialName}.`, 'success');
          }}
          onScannedDestination={(parsed) => {
            setIndoorViewer({
              isOpen: true,
              buildingId: parsed.buildingId,
              floorId: parsed.floorId || null,
              roomId: parsed.roomId || null
            });
          }}
        />
      </Suspense>

      {!isNavigating && (
        <WalkingAvatar
          campusUser={campusUser}
          stepSummary={stepSummary}
          activeRoute={activeRoute}
          isLoginPage={false}
        />
      )}
      {welcomeOverlay}
    </div>
  );
}

function positionBlock(userPosition, gpsStatus, gpsError, poorAccuracy, onDismissError) {
  if (gpsError) {
    return (
      <div className="pm-gps-err">
        <div>
          {gpsError}{' '}
          <small style={{ display: 'block', marginTop: 4, color: '#5f6368' }}>
            Tip: Embedded IDE preview tabs block browser GPS; open in Chrome/Edge and allow Location, or use any manual building/gate start.
          </small>
        </div>
        {onDismissError && (
          <button
            type="button"
            className="pm-btn-secondary pm-btn-sm"
            style={{ marginTop: 6 }}
            onClick={onDismissError}
          >
            Dismiss & Use Manual Start
          </button>
        )}
      </div>
    );
  }
  if (gpsStatus === 'requesting' && !userPosition) {
    return <div className="pm-gps-msg">Waiting for live device GPS coordinates...</div>;
  }
  if (!userPosition) {
    return (
      <div className="pm-gps-msg">
        GPS inactive. Default starting point: <strong>University Main Entrance</strong>. Indoor GPS may have reduced accuracy.
      </div>
    );
  }
  return (
    <div className="pm-gps-details">
      <div><span>Latitude:</span> <code>{userPosition.latitude.toFixed(6)}</code></div>
      <div><span>Longitude:</span> <code>{userPosition.longitude.toFixed(6)}</code></div>
      <div><span>Accuracy:</span> <code>±{userPosition.accuracy} m</code></div>
      <div><span>Updated:</span> <span>{formatTimeAgo(userPosition.timestamp)}</span></div>
      {poorAccuracy && (
        <div className="pm-gps-warn">
          Weak/indoor GPS (±{userPosition.accuracy}m). Consider selecting a manual campus entrance.
        </div>
      )}
    </div>
  );
}
