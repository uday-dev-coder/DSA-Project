import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  GeoJSON,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Compass,
  Crosshair,
  Layers,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw
} from 'lucide-react';
import { CAMPUS_CENTER, CAMPUS_DEFAULT_ZOOM, CATEGORY_STYLE } from '../../utils/mapConfig.js';

function createBuildingPin(loc, isSelected) {
  const style = CATEGORY_STYLE[loc.category] || CATEGORY_STYLE.Facility;
  const isVerified = loc.provenance?.verificationStatus === 'Verified';
  const ring = isSelected ? 'box-shadow: 0 0 0 4px rgba(26,115,232,0.35), 0 4px 12px rgba(0,0,0,0.3); transform: scale(1.18);' : 'box-shadow: 0 2px 8px rgba(0,0,0,0.28);';
  const badgeDot = !isVerified ? `<span class="pin-est-dot" title="${loc.provenance?.verificationStatus || 'Estimated'}"></span>` : '';

  return L.divIcon({
    className: 'pm-marker-wrapper',
    html: `<div class="pm-pin" style="background:${style.color}; ${ring}">${loc.officialName.slice(0, 1)}${badgeDot}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -16]
  });
}

function createUserLocationIcon(heading) {
  const headingCone =
    typeof heading === 'number'
      ? `<div class="pm-heading-cone" style="transform: rotate(${heading}deg);"></div>`
      : '';
  return L.divIcon({
    className: 'pm-user-loc-wrap',
    html: `<div class="pm-user-loc">${headingCone}<div class="pm-user-pulse"></div><div class="pm-user-dot"></div></div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16]
  });
}

function createDestPin() {
  return L.divIcon({
    className: 'pm-dest-wrap',
    html: `<div class="pm-dest-pin"><span></span></div>`,
    iconSize: [30, 38],
    iconAnchor: [15, 36]
  });
}

function createStopNumberPin(num, isFinal) {
  return L.divIcon({
    className: 'pm-stop-num-wrap',
    html: `<div class="pm-stop-num-pin ${isFinal ? 'final' : ''}">${num}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });
}

function createSharedUserPin() {
  return L.divIcon({
    className: 'pm-shared-wrap',
    html: `<div class="pm-shared-pin"></div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11]
  });
}

function createPreviewWalkerIcon() {
  return L.divIcon({
    className: 'pm-preview-walker-wrap',
    html: `<div class="pm-preview-walker-pin"><span></span></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13]
  });
}

function createGraphNodeIcon(isFromSelected) {
  return L.divIcon({
    className: 'pm-gnode-wrap',
    html: `<div class="pm-gnode-dot ${isFromSelected ? 'selected' : ''}"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8]
  });
}

function MapController({ focusTarget, routeCoords, mapInstanceRef }) {
  const map = useMap();
  const lastFitSigRef = useRef('');

  useEffect(() => {
    mapInstanceRef.current = map;
    const container = map.getContainer();
    const refreshSize = () => map.invalidateSize({ animate: false });
    const ro = typeof ResizeObserver !== 'undefined' && container ? new ResizeObserver(refreshSize) : null;
    if (ro && container) ro.observe(container);
    window.addEventListener('resize', refreshSize);
    window.addEventListener('orientationchange', refreshSize);
    const t = setTimeout(refreshSize, 250);
    return () => {
      clearTimeout(t);
      ro?.disconnect();
      window.removeEventListener('resize', refreshSize);
      window.removeEventListener('orientationchange', refreshSize);
    };
  }, [map, mapInstanceRef]);

  useEffect(() => {
    if (focusTarget?.lat != null && focusTarget?.lon != null) {
      map.flyTo([focusTarget.lat, focusTarget.lon], focusTarget.zoom || 18, { duration: 0.9 });
    }
  }, [focusTarget, map]);

  useEffect(() => {
    if (routeCoords && routeCoords.length >= 2) {
      const first = routeCoords[0];
      const last = routeCoords[routeCoords.length - 1];
      const sig = `${routeCoords.length}:${first?.[0]},${first?.[1]}->${last?.[0]},${last?.[1]}`;
      if (sig !== lastFitSigRef.current) {
        lastFitSigRef.current = sig;
        map.fitBounds(routeCoords, { padding: [70, 70], maxZoom: 19 });
      }
    } else {
      lastFitSigRef.current = '';
    }
  }, [routeCoords, map]);

  return null;
}

function MapClickHandler({ onMapClick, placementMode }) {
  const [clickedCoord, setClickedCoord] = useState(null);

  useMapEvents({
    click(e) {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lon = Number(e.latlng.lng.toFixed(6));
      if (placementMode) {
        onMapClick?.({ lat, lon });
        setClickedCoord(null);
      } else {
        setClickedCoord([lat, lon]);
      }
    }
  });

  if (!clickedCoord || placementMode) return null;
  return (
    <Popup position={clickedCoord} eventHandlers={{ remove: () => setClickedCoord(null) }}>
      <div className="pm-coord-popup">
        <strong>Campus Coordinate Inspector</strong>
        <code>{clickedCoord[0]}, {clickedCoord[1]}</code>
        <small>Click a building marker for verified details & Dijkstra routing.</small>
      </div>
    </Popup>
  );
}

export default function CampusMap({
  locations,
  overlays,
  pathways,
  selectedLocation,
  onSelectLocation,
  activeRoute,
  userPosition,
  isTrackingGps,
  onLocateMe,
  focusTarget,
  sharedPeerLocation,
  placementMode,
  onPlacementClick,
  graphNodes = [],
  nodePickMode = null,
  previewCoord = null,
  crowdAdvisory = null,
  showCrowdOverlay = true,
  onToggleCrowdOverlay,
  onSelectRouteOption
}) {
  const mapRef = useRef(null);
  const [baseLayer, setBaseLayer] = useState('osm'); // 'osm' | 'satellite'
  const [showCampusOverlay, setShowCampusOverlay] = useState(true);
  const [showWalkwayNetwork, setShowWalkwayNetwork] = useState(true);
  const [showLayerMenu, setShowLayerMenu] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const mappedLocations = useMemo(
    () => locations.filter((l) => l.latitude != null && l.longitude != null),
    [locations]
  );

  const outdoorPickNodes = useMemo(
    () => (nodePickMode ? graphNodes.filter((n) => !n.floorId && n.latitude != null && n.longitude != null) : []),
    [graphNodes, nodePickMode]
  );

  const outdoorPathways = useMemo(
    () =>
      pathways.filter(
        (pw) =>
          !pw.floorId &&
          (!pw.edgeType || pw.edgeType === 'outdoor_path' || pw.edgeType === 'accessible_ramp')
      ),
    [pathways]
  );

  const routeCoords =
    activeRoute?.outdoorCoordinates?.length >= 2
      ? activeRoute.outdoorCoordinates
      : activeRoute?.coordinates || null;

  const crowdedEdgeLookup = useMemo(() => {
    const map = new Map();
    for (const ce of crowdAdvisory?.crowdedEdges || []) {
      map.set(ce.edgeId, ce);
    }
    return map;
  }, [crowdAdvisory]);

  const userIcon = useMemo(
    () => createUserLocationIcon(userPosition?.heading ?? null),
    [userPosition?.heading]
  );

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const handleRecenterCampus = () => {
    mapRef.current?.flyTo(CAMPUS_CENTER, CAMPUS_DEFAULT_ZOOM, { duration: 0.8 });
  };

  const overlayStyle = (feature) => {
    const kind = feature?.properties?.kind;
    const isTargetPoly =
      selectedLocation &&
      (feature?.properties?.locationId === selectedLocation.locationId ||
        feature?.properties?.name === selectedLocation.officialName);
    if (isTargetPoly) {
      return { color: '#1d4ed8', weight: 3, fillColor: '#3b82f6', fillOpacity: 0.36 };
    }
    if (kind === 'boundary') {
      return { color: '#1d4ed8', weight: 2, dashArray: '6 5', fillColor: '#3b82f6', fillOpacity: 0.03 };
    }
    if (kind === 'lawn' || kind === 'sports') {
      return { color: '#16a34a', weight: 1, fillColor: '#22c55e', fillOpacity: 0.22 };
    }
    if (kind === 'fountain') {
      return { color: '#0284c7', weight: 2, fillColor: '#38bdf8', fillOpacity: 0.45 };
    }
    if (kind === 'parking') {
      return { color: '#475569', weight: 1, fillColor: '#94a3b8', fillOpacity: 0.28 };
    }
    return {
      color: feature?.properties?.color || '#3b82f6',
      weight: 1.5,
      fillColor: feature?.properties?.color || '#60a5fa',
      fillOpacity: 0.24
    };
  };

  const pathwayStyle = (pw) => {
    if (pw.status === 'Closed' || pw.status === 'Under Maintenance' || pw.status === 'Temporarily Blocked') {
      return { color: '#dc2626', weight: 4, dashArray: '6 6', opacity: 0.9 };
    }
    if (pw.status === 'Restricted') {
      return { color: '#d97706', weight: 3.5, dashArray: '4 5', opacity: 0.85 };
    }
    const crowdInfo = showCrowdOverlay ? crowdedEdgeLookup.get(pw.edgeId) : null;
    if (pw.congestion === 'High' || crowdInfo?.level === 'High') {
      return { color: '#ea580c', weight: 4, dashArray: '5 4', opacity: 0.9 };
    }
    if (pw.congestion === 'Moderate' || crowdInfo?.level === 'Moderate') {
      return { color: '#eab308', weight: 3.5, dashArray: '4 4', opacity: 0.85 };
    }
    return { color: '#10b981', weight: 2.5, opacity: 0.65 };
  };

  return (
    <div className={`pm-map-stage ${placementMode ? 'placement-cursor' : ''}`}>
      <MapContainer
        center={CAMPUS_CENTER}
        zoom={CAMPUS_DEFAULT_ZOOM}
        maxZoom={20}
        minZoom={14}
        zoomControl={false}
        style={{ width: '100%', height: '100%' }}
      >
        {baseLayer === 'osm' ? (
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={20}
            maxNativeZoom={19}
          />
        ) : (
          <TileLayer
            attribution='Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics'
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            maxZoom={20}
            maxNativeZoom={19}
          />
        )}

        <MapController
          focusTarget={focusTarget}
          routeCoords={routeCoords}
          mapInstanceRef={mapRef}
        />
        <MapClickHandler
          placementMode={Boolean(placementMode)}
          onMapClick={onPlacementClick}
        />

        {/* Simplified Campus Map Overlay (OSM Verified Polygons) */}
        {showCampusOverlay && overlays?.features && (
          <GeoJSON
            key={`overlay-${overlays.features.length}-${selectedLocation?.locationId || 'none'}`}
            data={overlays}
            style={overlayStyle}
            onEachFeature={(feature, layer) => {
              if (feature?.properties?.name && feature.properties.kind !== 'boundary') {
                layer.bindTooltip(feature.properties.name, { sticky: true, direction: 'top' });
              }
            }}
          />
        )}

        {/* Campus Pedestrian Walkway Graph Overlay (Outdoor Only) */}
        {showWalkwayNetwork &&
          outdoorPathways.map((pw) => (
            <Polyline
              key={`${pw.edgeId}-${pw.status}-${pw.congestion}`}
              positions={pw.geometry}
              pathOptions={pathwayStyle(pw)}
            >
              <Tooltip sticky>
                <div style={{ fontSize: '12px' }}>
                  <strong>Walkway {pw.edgeId}</strong> ({pw.distanceMeters} m)<br />
                  Status: <b>{pw.status}</b> • Congestion: {pw.congestion}
                </div>
              </Tooltip>
            </Polyline>
          ))}

        {/* Time-Based & Event Crowd Hotspots Overlay */}
        {showCrowdOverlay &&
          crowdAdvisory?.crowdedAreas?.map((spot) => {
            if (spot.latitude == null || spot.longitude == null) return null;
            const isHigh = spot.level === 'High';
            return (
              <Circle
                key={`crowd-${crowdAdvisory.timeSlot}-${spot.locationId}`}
                center={[spot.latitude, spot.longitude]}
                radius={spot.radiusMeters || 36}
                pathOptions={{
                  color: isHigh ? '#dc2626' : '#d97706',
                  weight: 2,
                  dashArray: '4 4',
                  fillColor: isHigh ? '#ef4444' : '#f59e0b',
                  fillOpacity: isHigh ? 0.22 : 0.16
                }}
              >
                <Tooltip direction="top">
                  <div style={{ fontSize: '12px' }}>
                    <strong>{spot.officialName}</strong> ({spot.level} Crowd • {crowdAdvisory.label})<br />
                    {spot.reason}<br />
                    <em>Relocate: {spot.relocationTip}</em>
                  </div>
                </Tooltip>
              </Circle>
            );
          })}

        {/* Alternate Suggested Paths (Clickable Gray Polylines under Primary Route) */}
        {(activeRoute?.alternativeRoutes || []).map((opt) => {
          const isSelected = (activeRoute?.routeIndex ?? 0) === opt.routeIndex;
          const optCoords = opt.outdoorCoordinates?.length >= 2 ? opt.outdoorCoordinates : opt.coordinates;
          if (isSelected || !optCoords || optCoords.length < 2) return null;
          return (
            <Polyline
              key={`alt-route-${opt.routeIndex}`}
              positions={optCoords}
              pathOptions={{
                color: '#64748b',
                weight: 5.5,
                opacity: 0.78,
                dashArray: '8 6',
                lineCap: 'round',
                lineJoin: 'round'
              }}
              eventHandlers={{
                click: () => onSelectRouteOption?.(opt)
              }}
            >
              <Tooltip sticky>
                <div style={{ fontSize: '12px' }}>
                  <strong>{opt.title}</strong> ({opt.badge})<br />
                  {opt.totalDistanceMeters} m • ~{opt.estimatedMinutes} min walk
                  {opt.deltaMeters > 0 ? ` (+${opt.deltaMeters} m)` : ''}
                  <br />
                  <em>Click line to switch route</em>
                </div>
              </Tooltip>
            </Polyline>
          );
        })}

        {/* Active Dijkstra Route Polyline */}
        {routeCoords && routeCoords.length >= 2 && (
          <>
            <Polyline
              positions={routeCoords}
              pathOptions={{ color: '#0c4a6e', weight: 9, opacity: 0.45, lineCap: 'round', lineJoin: 'round' }}
            />
            <Polyline
              positions={routeCoords}
              pathOptions={{ color: '#1a73e8', weight: 5.5, opacity: 0.98, lineCap: 'round', lineJoin: 'round' }}
            />
            {activeRoute?.isMultiStop && activeRoute?.stopsMeta?.length > 1 ? (
              activeRoute.stopsMeta.map((stop, idx) => {
                if (stop.latitude == null || stop.longitude == null) return null;
                const isFinal = idx === activeRoute.stopsMeta.length - 1;
                return (
                  <Marker
                    key={`stop-pin-${stop.stopNumber}-${stop.locationId || idx}`}
                    position={[stop.latitude, stop.longitude]}
                    icon={createStopNumberPin(stop.stopNumber, isFinal)}
                    zIndexOffset={isFinal ? 920 : 905}
                  >
                    <Tooltip direction="top" offset={[0, -14]}>
                      <strong>Stop {stop.stopNumber}: {stop.label}</strong><br />
                      Leg: {stop.fromPreviousMeters} m (~{stop.estimatedMinutes} min)
                    </Tooltip>
                  </Marker>
                );
              })
            ) : (
              <Marker position={routeCoords[routeCoords.length - 1]} icon={createDestPin()} zIndexOffset={900} />
            )}
          </>
        )}

        {/* Route Preview Walk Simulation Marker (Separate from Real GPS) */}
        {previewCoord && (
          <Marker position={previewCoord} icon={createPreviewWalkerIcon()} zIndexOffset={980}>
            <Tooltip permanent direction="top" offset={[0, -14]}>
              Route Preview Simulation
            </Tooltip>
          </Marker>
        )}

        {/* Admin Visual Graph Node Pickers for Connecting Pathways */}
        {nodePickMode &&
          outdoorPickNodes.map((gn) => {
            const isFrom = nodePickMode.fromNode?.nodeId === gn.nodeId;
            return (
              <Marker
                key={`pick-${gn.nodeId}`}
                position={[gn.latitude, gn.longitude]}
                icon={createGraphNodeIcon(isFrom)}
                zIndexOffset={960}
                eventHandlers={{
                  click: () => nodePickMode.onPickNode?.(gn)
                }}
              >
                <Tooltip direction="top" offset={[0, -8]}>
                  <strong>{gn.name}</strong> ({gn.nodeId})
                </Tooltip>
              </Marker>
            );
          })}

        {/* Campus Building & Facility Markers */}
        {mappedLocations.map((loc) => {
          const isSelected = selectedLocation?.locationId === loc.locationId;
          return (
            <Marker
              key={loc.locationId}
              position={[loc.latitude, loc.longitude]}
              icon={createBuildingPin(loc, isSelected)}
              zIndexOffset={isSelected ? 700 : 200}
              eventHandlers={{
                click: () => {
                  if (!placementMode) onSelectLocation(loc);
                }
              }}
            >
              <Tooltip direction="top" offset={[0, -14]}>
                <span>
                  {loc.officialName} ({loc.provenance?.verificationStatus})
                </span>
              </Tooltip>
            </Marker>
          );
        })}

        {/* Real-Time User GPS Position & Accuracy Circle */}
        {userPosition && (
          <>
            {userPosition.accuracy > 0 && userPosition.accuracy < 1000 && (
              <Circle
                center={[userPosition.latitude, userPosition.longitude]}
                radius={userPosition.accuracy}
                pathOptions={{
                  color: '#1a73e8',
                  weight: 1.5,
                  fillColor: '#4285f4',
                  fillOpacity: 0.14
                }}
              />
            )}
            <Marker
              position={[userPosition.latitude, userPosition.longitude]}
              icon={userIcon}
              zIndexOffset={1000}
            >
              <Popup>
                <div style={{ fontSize: '12px' }}>
                  <strong>Your Live GPS Position</strong><br />
                  Lat: {userPosition.latitude.toFixed(6)}<br />
                  Lon: {userPosition.longitude.toFixed(6)}<br />
                  Accuracy: ±{userPosition.accuracy} m
                </div>
              </Popup>
            </Marker>
          </>
        )}

        {/* Shared Peer Live Location */}
        {sharedPeerLocation && (
          <Marker
            position={[sharedPeerLocation.latitude, sharedPeerLocation.longitude]}
            icon={createSharedUserPin()}
            zIndexOffset={950}
          >
            <Tooltip permanent direction="top" offset={[0, -12]}>
              {sharedPeerLocation.ownerName} (Live Share)
            </Tooltip>
          </Marker>
        )}
      </MapContainer>

      {/* Placement Mode Banner */}
      {placementMode && (
        <div className="pm-placement-banner">
          <span>Click anywhere on the campus map to capture coordinates for: <strong>{placementMode.label}</strong></span>
          <button type="button" className="pm-btn-sm" onClick={placementMode.onCancel}>
            Cancel
          </button>
        </div>
      )}

      {/* Visual Node Pick Mode Banner */}
      {nodePickMode && (
        <div className="pm-placement-banner">
          <span>
            {nodePickMode.fromNode ? (
              <>
                Start Node: <strong>{nodePickMode.fromNode.name}</strong> — Now click an End Graph Node on the map
              </>
            ) : (
              <>Click the <strong>Start Graph Node</strong> (purple/blue dots) on the campus map</>
            )}
          </span>
          <button type="button" className="pm-btn-sm" onClick={nodePickMode.onCancel}>
            Cancel
          </button>
        </div>
      )}

      {/* Floating Google Maps-Style Controls (Right Bottom) */}
      <div className="pm-map-controls">
        {showLayerMenu && (
          <div className="pm-layer-popover">
            <div className="pm-layer-title">Map Layers</div>
            <div className="pm-layer-grid">
              <button
                type="button"
                className={`pm-layer-btn ${baseLayer === 'osm' ? 'active' : ''}`}
                onClick={() => setBaseLayer('osm')}
              >
                Street (OSM)
              </button>
              <button
                type="button"
                className={`pm-layer-btn ${baseLayer === 'satellite' ? 'active' : ''}`}
                onClick={() => setBaseLayer('satellite')}
              >
                Satellite
              </button>
            </div>
            <label className="pm-layer-check">
              <input
                type="checkbox"
                checked={showCampusOverlay}
                onChange={(e) => setShowCampusOverlay(e.target.checked)}
              />
              <span>Campus Footprints & Lawns</span>
            </label>
            <label className="pm-layer-check">
              <input
                type="checkbox"
                checked={showWalkwayNetwork}
                onChange={(e) => setShowWalkwayNetwork(e.target.checked)}
              />
              <span>Walkway Graph & Status</span>
            </label>
            <label className="pm-layer-check">
              <input
                type="checkbox"
                checked={showCrowdOverlay}
                onChange={(e) => onToggleCrowdOverlay?.(e.target.checked)}
              />
              <span>Crowd Radar (Time & Event)</span>
            </label>
          </div>
        )}

        <button
          type="button"
          className={`pm-ctrl-btn ${isTrackingGps ? 'active-gps' : ''}`}
          title={isTrackingGps ? 'Center on Live GPS' : 'Locate Me (Real GPS)'}
          onClick={onLocateMe}
        >
          <Crosshair size={20} />
        </button>

        <button
          type="button"
          className="pm-ctrl-btn pm-ctrl-hide-mobile"
          title="Recenter on Presidency University"
          onClick={handleRecenterCampus}
        >
          <RotateCcw size={18} />
        </button>

        <div className="pm-ctrl-group pm-ctrl-hide-mobile">
          <button
            type="button"
            className="pm-ctrl-btn"
            title="Zoom In"
            onClick={() => mapRef.current?.zoomIn()}
          >
            <Plus size={19} />
          </button>
          <button
            type="button"
            className="pm-ctrl-btn"
            title="Zoom Out"
            onClick={() => mapRef.current?.zoomOut()}
          >
            <Minus size={19} />
          </button>
        </div>

        <button
          type="button"
          className="pm-ctrl-btn"
          title="Compass / Reset View"
          onClick={handleRecenterCampus}
        >
          <Compass size={19} />
        </button>

        <button
          type="button"
          className={`pm-ctrl-btn ${showLayerMenu ? 'active' : ''}`}
          title="Map Layers"
          onClick={() => setShowLayerMenu((v) => !v)}
        >
          <Layers size={19} />
        </button>

        <button
          type="button"
          className="pm-ctrl-btn pm-ctrl-hide-mobile"
          title="Toggle Fullscreen"
          onClick={toggleFullscreen}
        >
          {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </button>
      </div>
    </div>
  );
}
