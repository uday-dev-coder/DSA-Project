import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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
  Navigation,
  Search,
  Share2,
  Shield,
  StopCircle,
  Users,
  X
} from 'lucide-react';
import { api } from './services/api.js';
import { useGeolocation } from './hooks/useGeolocation.js';
import { useSocket } from './hooks/useSocket.js';
import { useSpeechGuidance } from './hooks/useSpeechGuidance.js';
import CampusMap from './components/map/CampusMap.jsx';
import DestinationCard from './components/sidebar/DestinationCard.jsx';
import DirectionsPanel from './components/sidebar/DirectionsPanel.jsx';
import TurnByTurnHUD from './components/navigation/TurnByTurnHUD.jsx';
import LiveSharingModal from './components/modals/LiveSharingModal.jsx';
import ReportIssueModal from './components/modals/ReportIssueModal.jsx';
import AdminDashboard from './components/admin/AdminDashboard.jsx';
import IndoorFloorViewer from './components/indoor/IndoorFloorViewer.jsx';
import FacultyDirectory from './components/faculty/FacultyDirectory.jsx';
import { CAMPUS_CENTER, formatDistance, formatTimeAgo } from './utils/mapConfig.js';
import { io as ioClient } from 'socket.io-client';

const QUICK_CATEGORIES = ['All', 'Academic', 'Administrative', 'Dining', 'Facility', 'Sports', 'Parking', 'Health'];

export default function App() {
  const [locations, setLocations] = useState([]);
  const [overlays, setOverlays] = useState(null);
  const [pathways, setPathways] = useState([]);
  const [graphNodes, setGraphNodes] = useState([]);
  const [adminSession, setAdminSession] = useState(null);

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
  const [destinationRoom, setDestinationRoom] = useState(null);
  const [destinationFaculty, setDestinationFaculty] = useState(null);
  const [preferences, setPreferences] = useState({
    avoidStairs: false,
    preferRamps: false,
    wheelchairOnly: false,
    avoidRestricted: true
  });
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
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [adminFacultyAssignTarget, setAdminFacultyAssignTarget] = useState(null);
  const [placementMode, setPlacementMode] = useState(null);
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
  const showToast = useCallback((text, tone = 'info') => {
    setToast({ text, tone });
    setTimeout(() => setToast(null), 4500);
  }, []);

  // Hooks: Real GPS & Voice
  const {
    status: gpsStatus,
    errorMessage: gpsError,
    position: userPosition,
    poorAccuracy,
    isTracking: isTrackingGps,
    startTracking,
    stopTracking
  } = useGeolocation();

  const { voiceEnabled, setVoiceEnabled, speak, stopSpeaking } = useSpeechGuidance();

  // Load initial campus dataset
  const loadCampusData = useCallback(async () => {
    try {
      const [locsRes, ovRes, pwRes] = await Promise.all([
        api.getLocations(),
        api.getOverlays(),
        api.getPathways()
      ]);
      setLocations(locsRes.locations || []);
      setOverlays(ovRes);
      setPathways(pwRes.pathways || []);
      setGraphNodes(pwRes.nodes || []);
    } catch (err) {
      showToast(`Failed to load campus data: ${err.message}`, 'error');
    }
  }, [showToast]);

  useEffect(() => {
    loadCampusData();
    api.adminMe().then((res) => setAdminSession(res.user)).catch(() => setAdminSession(null));
  }, [loadCampusData]);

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
            preferences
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
      destinationId,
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

  useSocket({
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
        preferences
      })
      .then((res) => {
        if (res.recalculated && res.route) {
          setActiveRoute(res.route);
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
  }, [activeRoute, destinationFaculty, destinationId, destinationRoom, isNavigating, isPaused, preferences, speak, userPosition]);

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
      allowProvisionalDemo = Boolean(destinationFaculty?.isProvisional)
    } = {}) => {
      if (!locId && !roomObj && !facultyObj) return;
      setCalculatingRoute(true);
      setRouteError('');
      setRerouteNotice('');
      try {
        const payload = {
          destinationLocationId: locId || undefined,
          destinationRoomId: roomObj?.roomId || undefined,
          destinationFacultyId: facultyObj?.facultyId || undefined,
          allowProvisionalDemo,
          preferences
        };
        if (startMode === 'gps') {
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
          payload.startLocationId = manualStartId;
        }

        const result = await api.calculateRoute(payload);
        setActiveRoute(result);
        setCurrentStepIdx(0);
        showToast(
          result.isProvisionalRoute
            ? `Provisional Demo Route: ${formatDistance(result.totalDistanceMeters)} (~${result.estimatedMinutes} min)`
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
    [destinationFaculty, destinationId, destinationRoom, manualStartId, preferences, showToast, startMode, userPosition]
  );

  const handleOpenDirectionsTo = (loc) => {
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

  const handleCalculateRoute = () => computeAndSetRoute();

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
    } catch (err) {
      showToast(`Failed to place pin: ${err.message}`, 'error');
    }
  };

  const destinationLocation = locations.find((l) => l.locationId === destinationId) || selectedLocation;

  return (
    <div className="pm-shell">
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
              type="text"
              placeholder="Search buildings, classrooms, labs, MCA, or faculty names..."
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

          {/* 3-State Mobile Bottom Sheet Grabber (collapsed -> half -> full -> collapsed) */}
          <div className="pm-sheet-grabber-wrap">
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

          {/* Branding Header */}
          <div className="pm-brand-bar">
            <div className="pm-brand-logo">
              <Compass size={22} />
              <div>
                <div className="pm-brand-name">Presidency Maps</div>
                <div className="pm-brand-tag">Explore Campus. Find Your Way. Navigate Smarter.</div>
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
          <div className="pm-sidebar-content">
            {/* Live GPS Coordinates & Accuracy Panel */}
            <div className="pm-gps-card">
              <div className="pm-gps-top">
                <span className="pm-gps-title">
                  <Crosshair size={15} /> Real-Time GPS Status
                </span>
                {isTrackingGps ? (
                  <button type="button" className="pm-btn-danger-xs" onClick={stopTracking}>
                    <StopCircle size={13} /> Stop Tracking
                  </button>
                ) : (
                  <button type="button" className="pm-btn-primary-xs" onClick={startTracking}>
                    Enable GPS
                  </button>
                )}
              </div>

              {positionBlock(userPosition, gpsStatus, gpsError, poorAccuracy)}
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
                startMode={startMode}
                setStartMode={setStartMode}
                manualStartId={manualStartId}
                setManualStartId={setManualStartId}
                destinationId={destinationId}
                setDestinationId={setDestinationId}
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
                userPosition={userPosition}
                poorAccuracy={poorAccuracy}
                activeRoute={activeRoute}
                routeError={routeError}
                calculating={calculatingRoute}
                onCalculateRoute={handleCalculateRoute}
                onStartNavigation={handleStartNavigation}
                onClearRoute={() => {
                  setActiveRoute(null);
                  setDestinationRoom(null);
                  setDestinationFaculty(null);
                  setRouteError('');
                }}
              />
            )}

            {activeView === 'faculty' && (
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
                  setShowAdminModal(true);
                }}
              />
            )}

            {activeView === 'saved' && (
              <div className="pm-directory-list">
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
            <button type="button" className="pm-footer-btn" onClick={() => setShowSharingModal(true)}>
              <Share2 size={15} /> {activeShare ? 'Sharing Live' : 'Share'}
            </button>
            <button type="button" className="pm-footer-btn" onClick={() => setShowReportModal(true)}>
              <AlertTriangle size={15} /> Report
            </button>
            <button
              type="button"
              className="pm-footer-btn"
              onClick={() => {
                setAdminFacultyAssignTarget(null);
                setShowAdminModal(true);
              }}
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
                setActiveView(id);
                setSheetState((prev) => (prev === 'collapsed' ? (id === 'faculty' ? 'full' : 'half') : prev));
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
        <div className={`pm-bottom-nav-card ${sidebarOpen ? 'shifted' : ''}`}>
          <div className="pm-bnc-info">
            <div className="pm-bnc-dest">
              {destinationFaculty?.label || destinationRoom?.label || destinationLocation?.officialName || 'Route Ready'}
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

      {/* MODALS */}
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

      <AdminDashboard
        isOpen={showAdminModal}
        onClose={() => {
          setShowAdminModal(false);
          setAdminFacultyAssignTarget(null);
          api.adminMe().then((res) => setAdminSession(res.user)).catch(() => setAdminSession(null));
        }}
        locations={locations}
        pathways={pathways}
        graphNodes={graphNodes}
        userPosition={userPosition}
        onDataChanged={loadCampusData}
        initialFacultyForCabin={adminFacultyAssignTarget}
        onStartPlacementMode={(locationId, label) =>
          setPlacementMode({
            locationId,
            label,
            onCancel: () => setPlacementMode(null)
          })
        }
      />
    </div>
  );
}

function positionBlock(userPosition, gpsStatus, gpsError, poorAccuracy) {
  if (gpsError) {
    return <div className="pm-gps-err">{gpsError}</div>;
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
