import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Compass,
  Copy,
  Edit3,
  Layers,
  Minus,
  Navigation,
  Plus,
  QrCode,
  RotateCcw,
  ShieldAlert,
  X
} from 'lucide-react';
import { api } from '../../services/api.js';
import { buildCampusShareUrl, buildQrSvgDataUri } from '../../utils/qrSvg.js';

const ROOM_COLORS = {
  classroom: { fill: '#dbeafe', stroke: '#2563eb', text: '#1e3a8a', label: 'Classroom' },
  laboratory: { fill: '#ede9fe', stroke: '#7c3aed', text: '#4c1d95', label: 'Lab' },
  faculty_cabin: { fill: '#dcfce7', stroke: '#16a34a', text: '#14532d', label: 'Faculty Cabin' },
  department_office: { fill: '#fef3c7', stroke: '#d97706', text: '#78350f', label: 'Dept Office' },
  admin_office: { fill: '#fee2e2', stroke: '#dc2626', text: '#7f1d1d', label: 'Admin Office' },
  seminar_hall: { fill: '#e0f2fe', stroke: '#0284c7', text: '#0c4a6e', label: 'Seminar Hall' },
  library: { fill: '#fce7f3', stroke: '#db2777', text: '#831843', label: 'Library' },
  reception: { fill: '#e0e7ff', stroke: '#4f46e5', text: '#312e81', label: 'Reception/Lobby' },
  staircase: { fill: '#ffedd5', stroke: '#ea580c', text: '#7c2d12', label: 'Stairs' },
  elevator: { fill: '#ccfbf1', stroke: '#0d9488', text: '#134e4a', label: 'Elevator' },
  restroom: { fill: '#f1f5f9', stroke: '#64748b', text: '#334155', label: 'Restroom' },
  emergency_exit: { fill: '#fecaca', stroke: '#b91c1c', text: '#7f1d1d', label: 'Exit' },
  facility: { fill: '#f0fdf4', stroke: '#15803d', text: '#14532d', label: 'Facility' }
};

export default function IndoorFloorViewer({
  buildingId,
  initialFloorId = null,
  highlightRoomId = null,
  activeRoute = null,
  adminSession = null,
  onClose,
  onNavigateToRoom,
  onSurveyUpdated
}) {
  const [buildingsList, setBuildingsList] = useState([]);
  const [selectedBuildingId, setSelectedBuildingId] = useState(buildingId || 'school_of_management');
  const [buildingData, setBuildingData] = useState(null);
  const [floors, setFloors] = useState([]);
  const [selectedFloorId, setSelectedFloorId] = useState(initialFloorId);
  const [floorDetail, setFloorDetail] = useState(null);
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showQrPopover, setShowQrPopover] = useState(false);
  const [copiedQrUrl, setCopiedQrUrl] = useState(false);

  // Survey Floor Editor state
  const [showEditor, setShowEditor] = useState(false);
  const [pickCoordsMode, setPickCoordsMode] = useState(false);
  const [newFloorForm, setNewFloorForm] = useState({ floorNumber: 2, floorName: 'Second Floor' });
  const [newRoomForm, setNewRoomForm] = useState({
    roomNumber: '',
    name: '',
    roomType: 'classroom',
    department: '',
    x: 240,
    y: 110
  });
  const [editorMessage, setEditorMessage] = useState('');
  const svgRef = useRef(null);

  useEffect(() => {
    api.getBuildings().then((res) => setBuildingsList(res.buildings || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (buildingId) setSelectedBuildingId(buildingId);
  }, [buildingId]);

  useEffect(() => {
    if (initialFloorId) setSelectedFloorId(initialFloorId);
  }, [initialFloorId]);

  const loadBuilding = async (bId, preferredFloorId = null) => {
    setLoading(true);
    setError('');
    try {
      const data = await api.getBuildingDetails(bId);
      setBuildingData(data.building);
      const sortedFloors = data.floors || [];
      setFloors(sortedFloors);
      const nextFloor =
        (preferredFloorId && sortedFloors.find((f) => f.floorId === preferredFloorId)?.floorId) ||
        sortedFloors[0]?.floorId ||
        null;
      setSelectedFloorId(nextFloor);
      if (!nextFloor) {
        setFloorDetail(null);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedBuildingId) {
      loadBuilding(selectedBuildingId, initialFloorId);
    }
  }, [selectedBuildingId]);

  const loadFloor = async (bId, fId) => {
    if (!bId || !fId) return;
    setLoading(true);
    setError('');
    try {
      const detail = await api.getFloorLayout(bId, fId);
      setFloorDetail(detail);
      const found = highlightRoomId
        ? (detail.rooms || []).find((r) => r.roomId === highlightRoomId) || null
        : null;
      setSelectedRoom(found);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedBuildingId && selectedFloorId) {
      loadFloor(selectedBuildingId, selectedFloorId);
    }
  }, [selectedBuildingId, selectedFloorId]);

  const indoorRoutePolylines = useMemo(() => {
    if (!activeRoute || !selectedFloorId) return [];
    const lines = [];
    for (const seg of activeRoute.indoorSegments || []) {
      if (seg.floorId === selectedFloorId && Array.isArray(seg.points) && seg.points.length >= 2) {
        const cleanPts = seg.points.filter((pt) => Array.isArray(pt) && pt[0] != null && pt[1] != null);
        if (cleanPts.length >= 2) lines.push(cleanPts);
      }
    }
    return lines;
  }, [activeRoute, selectedFloorId]);

  const floorTransitionsOnFloor = useMemo(() => {
    if (!activeRoute?.floorTransitions || !selectedFloorId) return [];
    return activeRoute.floorTransitions.filter(
      (t) => t.fromFloorId === selectedFloorId || t.toFloorId === selectedFloorId
    );
  }, [activeRoute, selectedFloorId]);

  const handleSvgClick = (e) => {
    if (!pickCoordsMode || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const w = floorDetail?.floor?.svgWidth || 800;
    const h = floorDetail?.floor?.svgHeight || 480;
    const clickX = Math.round(((e.clientX - rect.left) / rect.width) * w);
    const clickY = Math.round(((e.clientY - rect.top) / rect.height) * h);
    setNewRoomForm((prev) => ({
      ...prev,
      x: Math.max(20, Math.min(w - 130, clickX - 55)),
      y: Math.max(20, Math.min(h - 80, clickY - 35))
    }));
    setPickCoordsMode(false);
    setEditorMessage(`Picked canvas coordinates (${clickX}, ${clickY}).`);
  };

  const handleCreateFloor = async (e) => {
    e.preventDefault();
    setEditorMessage('');
    try {
      const res = await api.createFloor(selectedBuildingId, {
        floorNumber: Number(newFloorForm.floorNumber),
        floorName: newFloorForm.floorName,
        verificationStatus: 'Verified'
      });
      setEditorMessage(`Added ${res.floor.floorName} and linked staircase access.`);
      await loadBuilding(selectedBuildingId, res.floor.floorId);
      onSurveyUpdated?.();
    } catch (err) {
      setEditorMessage(`Error: ${err.message}`);
    }
  };

  const [editingRoomId, setEditingRoomId] = useState(null);

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    if (!selectedFloorId) return;
    setEditorMessage('');
    try {
      if (editingRoomId) {
        const res = await api.updateRoom(selectedBuildingId, selectedFloorId, editingRoomId, {
          ...newRoomForm,
          x: Number(newRoomForm.x),
          y: Number(newRoomForm.y),
          verificationStatus: 'Verified'
        });
        setEditorMessage(`Updated "${res.room.name}" cleanly.`);
        setEditingRoomId(null);
      } else {
        const res = await api.createRoom(selectedBuildingId, selectedFloorId, {
          ...newRoomForm,
          x: Number(newRoomForm.x),
          y: Number(newRoomForm.y),
          verificationStatus: 'Verified'
        });
        setEditorMessage(`Added "${res.room.name}" & connected to indoor Dijkstra graph.`);
      }
      setNewRoomForm((prev) => ({ ...prev, roomNumber: '', name: '', department: '' }));
      await loadFloor(selectedBuildingId, selectedFloorId);
      onSurveyUpdated?.();
    } catch (err) {
      setEditorMessage(`Error: ${err.message}`);
    }
  };

  const handleDeleteRoom = async (room) => {
    if (!selectedFloorId || !room?.roomId) return;
    setEditorMessage('');
    try {
      await api.deleteRoom(selectedBuildingId, selectedFloorId, room.roomId);
      setEditorMessage(`Removed "${room.name}" from ${floor?.floorName || 'floor'}.`);
      if (editingRoomId === room.roomId) {
        setEditingRoomId(null);
        setNewRoomForm({ roomNumber: '', name: '', roomType: 'classroom', department: '', x: 240, y: 110 });
      }
      await loadFloor(selectedBuildingId, selectedFloorId);
      onSurveyUpdated?.();
    } catch (err) {
      setEditorMessage(`Error: ${err.message}`);
    }
  };

  const floor = floorDetail?.floor;
  const rooms = floorDetail?.rooms || [];
  const viewW = floor?.svgWidth || 800;
  const viewH = floor?.svgHeight || 480;
  const activeHighlightRoomId = selectedRoom?.roomId || highlightRoomId || activeRoute?.targetRoom?.roomId;

  return (
    <div className="pm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Indoor Floor Explorer">
      <div className="pm-indoor-modal">
        <div className="pm-indoor-header">
          <div className="pm-indoor-title-wrap">
            <Building2 size={20} color="#1a73e8" />
            <div>
              <h3>Indoor Campus & Floor Navigation</h3>
              <small>
                {buildingData?.officialName || 'Select Building'} •{' '}
                {buildingData?.provenance?.verificationStatus || 'Estimated'}
              </small>
            </div>
          </div>
          <div className="pm-indoor-header-actions">
            {selectedBuildingId && (
              <button
                type="button"
                className={`pm-btn-chip ${showQrPopover ? 'active' : ''}`}
                onClick={() => setShowQrPopover((v) => !v)}
                title="Share floor/room QR code"
              >
                <QrCode size={14} /> Room QR
              </button>
            )}
            {adminSession && (
              <button
                type="button"
                className={`pm-btn-chip ${showEditor ? 'active' : ''}`}
                onClick={() => setShowEditor((v) => !v)}
              >
                <Edit3 size={14} /> Survey Floor Editor
              </button>
            )}
            <button type="button" className="pm-icon-btn" onClick={onClose} title="Close Indoor Map">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Building & Floor Selector Bar */}
        <div className="pm-indoor-toolbar">
          <div className="pm-indoor-select-group">
            <label htmlFor="indoor-bld-select">Building</label>
            <select
              id="indoor-bld-select"
              value={selectedBuildingId}
              onChange={(e) => {
                setSelectedRoom(null);
                setSelectedBuildingId(e.target.value);
              }}
            >
              {buildingsList.map((b) => (
                <option key={b.buildingId} value={b.buildingId}>
                  {b.officialName} ({b.floors?.length || 0} floors)
                </option>
              ))}
            </select>
          </div>

          <div className="pm-floor-pills" role="tablist" aria-label="Floor Selector">
            {floors.map((f) => (
              <button
                key={f.floorId}
                type="button"
                className={`pm-floor-pill ${f.floorId === selectedFloorId ? 'active' : ''}`}
                onClick={() => {
                  setSelectedRoom(null);
                  setSelectedFloorId(f.floorId);
                }}
              >
                <Layers size={13} />
                {f.floorName}
              </button>
            ))}
          </div>

          <div className="pm-indoor-zoom-controls">
            <button type="button" onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(1))))} title="Zoom In">
              <Plus size={14} />
            </button>
            <button type="button" onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.2).toFixed(1))))} title="Zoom Out">
              <Minus size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              title="Reset Zoom"
            >
              <RotateCcw size={14} />
            </button>
          </div>
        </div>

        {/* Provenance & Active Indoor Route Banner */}
        {showQrPopover && selectedBuildingId && (
          <div className="pm-qr-share-card pm-qr-indoor-bar">
            <img
              src={buildQrSvgDataUri(
                buildCampusShareUrl({
                  buildingId: selectedBuildingId,
                  floorId: selectedFloorId,
                  roomId: activeHighlightRoomId || undefined
                })
              )}
              alt="Indoor Floor Deep-Link QR"
              className="pm-qr-img"
            />
            <div className="pm-qr-info">
              <strong>
                {selectedRoom ? `${selectedRoom.roomNumber || ''} ${selectedRoom.name}` : floor?.floorName || buildingData?.officialName}
              </strong>
              <small>Direct floor/room link — opens straight to this indoor plan.</small>
              <button
                type="button"
                className="pm-btn-sm-primary"
                onClick={() => {
                  const link = buildCampusShareUrl({
                    buildingId: selectedBuildingId,
                    floorId: selectedFloorId,
                    roomId: activeHighlightRoomId || undefined
                  });
                  navigator.clipboard?.writeText(link).then(() => {
                    setCopiedQrUrl(true);
                    setTimeout(() => setCopiedQrUrl(false), 2000);
                  }).catch(() => {});
                }}
              >
                <Copy size={13} /> {copiedQrUrl ? 'Copied!' : 'Copy Floor/Room Link'}
              </button>
            </div>
          </div>
        )}
        {floor?.provenance && (
          <div className="pm-indoor-provenance-bar">
            <span className={`pm-badge pm-badge-${floor.provenance.verificationStatus === 'Verified' ? 'verified' : 'estimated'}`}>
              {floor.provenance.verificationStatus}
            </span>
            <span>{floor.provenance.notes || buildingData?.floorPlanRef}</span>
            {floorTransitionsOnFloor.length > 0 && (
              <span className="pm-transition-pill">
                <Compass size={13} />
                {floorTransitionsOnFloor.map((t) => `${t.type === 'elevator' ? 'Elevator' : 'Stairs'}: ${t.fromName} → ${t.toName}`).join(' • ')}
              </span>
            )}
          </div>
        )}

        <div className="pm-indoor-body">
          {/* Interactive SVG Floor Plan */}
          <div className="pm-indoor-canvas-wrap">
            {loading && <div className="pm-indoor-loading">Loading floor plan...</div>}
            {error && <div className="pm-error-banner">{error}</div>}
            {pickCoordsMode && (
              <div className="pm-pick-coords-banner">
                Click anywhere inside the floor plan SVG to position the new room or cabin.
              </div>
            )}

            {floor && (
              <svg
                ref={svgRef}
                className={`pm-indoor-svg ${pickCoordsMode ? 'picking' : ''}`}
                viewBox={`0 0 ${viewW} ${viewH}`}
                style={{ transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)` }}
                onClick={handleSvgClick}
              >
                <defs>
                  <pattern id="indoorGrid" width="40" height="40" patternUnits="userSpaceOnUse">
                    <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#e2e8f0" strokeWidth="0.7" />
                  </pattern>
                </defs>

                {/* Building Outer Shell */}
                <rect x="18" y="18" width={viewW - 36} height={viewH - 36} rx="14" fill="#f8fafc" stroke="#94a3b8" strokeWidth="2.5" />
                <rect x="20" y="20" width={viewW - 40} height={viewH - 40} rx="12" fill="url(#indoorGrid)" opacity="0.6" />

                {/* Corridors */}
                {(floor.corridors || []).map((c) => {
                  const pts = (c.points || []).map((p) => p.join(',')).join(' ');
                  return (
                    <g key={c.id}>
                      <polyline
                        points={pts}
                        fill="none"
                        stroke="#cbd5e1"
                        strokeWidth="34"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <polyline
                        points={pts}
                        fill="none"
                        stroke="#e2e8f0"
                        strokeWidth="28"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  );
                })}

                {/* Indoor Corridor Pathways */}
                {(floorDetail?.pathways || []).map((pw) => {
                  const pts = (pw.indoorGeometry || []).filter((pt) => pt[0] != null && pt[1] != null);
                  if (pts.length < 2) return null;
                  return (
                    <polyline
                      key={pw.edgeId}
                      points={pts.map((p) => p.join(',')).join(' ')}
                      fill="none"
                      stroke="#94a3b8"
                      strokeWidth="1.5"
                      strokeDasharray="3 4"
                    />
                  );
                })}

                {/* Rooms / Classrooms / Cabins / Stairs / Elevators */}
                {rooms.map((rm) => {
                  const palette = ROOM_COLORS[rm.roomType] || ROOM_COLORS.facility;
                  const isHighlighted = activeHighlightRoomId === rm.roomId;
                  return (
                    <g
                      key={rm.roomId}
                      className="pm-svg-room"
                      onClick={(ev) => {
                        if (pickCoordsMode) return;
                        ev.stopPropagation();
                        setSelectedRoom(rm);
                      }}
                    >
                      <rect
                        x={rm.x}
                        y={rm.y}
                        width={rm.width || 110}
                        height={rm.height || 70}
                        rx="8"
                        fill={palette.fill}
                        stroke={isHighlighted ? '#1a73e8' : palette.stroke}
                        strokeWidth={isHighlighted ? 3.5 : 1.6}
                      />
                      <text
                        x={rm.x + (rm.width || 110) / 2}
                        y={rm.y + 22}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="700"
                        fill={palette.text}
                      >
                        {rm.roomNumber || palette.label}
                      </text>
                      <text
                        x={rm.x + (rm.width || 110) / 2}
                        y={rm.y + 40}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="600"
                        fill="#1e293b"
                      >
                        {rm.name.length > 20 ? `${rm.name.slice(0, 19)}…` : rm.name}
                      </text>
                      <text
                        x={rm.x + (rm.width || 110) / 2}
                        y={rm.y + 56}
                        textAnchor="middle"
                        fontSize="9"
                        fill="#64748b"
                      >
                        {rm.provenance?.verificationStatus || 'Estimated'}
                      </text>
                    </g>
                  );
                })}

                {/* Active Indoor Dijkstra Shortest Path */}
                {indoorRoutePolylines.map((pts, idx) => (
                  <g key={`route-${idx}`}>
                    <polyline
                      points={pts.map((p) => p.join(',')).join(' ')}
                      fill="none"
                      stroke="#1a73e8"
                      strokeWidth="5"
                      strokeDasharray="8 5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx={pts[0][0]} cy={pts[0][1]} r="7" fill="#16a34a" stroke="#fff" strokeWidth="2" />
                    <circle
                      cx={pts[pts.length - 1][0]}
                      cy={pts[pts.length - 1][1]}
                      r="8"
                      fill="#ea4335"
                      stroke="#fff"
                      strokeWidth="2.5"
                    />
                  </g>
                ))}
              </svg>
            )}

            {/* Legend */}
            <div className="pm-indoor-legend">
              <span><i style={{ background: '#dbeafe', borderColor: '#2563eb' }} /> Classroom</span>
              <span><i style={{ background: '#ede9fe', borderColor: '#7c3aed' }} /> Lab</span>
              <span><i style={{ background: '#dcfce7', borderColor: '#16a34a' }} /> Faculty Cabin</span>
              <span><i style={{ background: '#ffedd5', borderColor: '#ea580c' }} /> Stairs</span>
              <span><i style={{ background: '#ccfbf1', borderColor: '#0d9488' }} /> Elevator</span>
              <span><i style={{ background: '#1a73e8', borderColor: '#1a73e8' }} /> Dijkstra Path</span>
            </div>
          </div>

          {/* Right Panel: Room Inspector, Floor Room List, or Survey Editor */}
          <aside className="pm-indoor-inspector">
            {showEditor && adminSession ? (
              <div className="pm-survey-floor-editor">
                <h4>Campus Survey Floor Editor</h4>
                {editorMessage && <div className="pm-info-banner">{editorMessage}</div>}

                <form className="pm-editor-box" onSubmit={handleCreateFloor}>
                  <strong>Add Floor to {buildingData?.officialName}</strong>
                  <div className="pm-form-row-2">
                    <input
                      type="number"
                      placeholder="Floor # (e.g. 2)"
                      value={newFloorForm.floorNumber}
                      onChange={(e) => setNewFloorForm({ ...newFloorForm, floorNumber: e.target.value })}
                      required
                    />
                    <input
                      type="text"
                      placeholder="Name (e.g. Second Floor)"
                      value={newFloorForm.floorName}
                      onChange={(e) => setNewFloorForm({ ...newFloorForm, floorName: e.target.value })}
                      required
                    />
                  </div>
                  <button type="submit" className="pm-btn-primary">Add Floor & Link Stairs</button>
                </form>

                {selectedFloorId && (
                  <form className="pm-editor-box" onSubmit={handleCreateRoom}>
                    <strong>{editingRoomId ? `Edit Room on ${floor?.floorName}` : `Add Room / Cabin on ${floor?.floorName}`}</strong>
                    <input
                      type="text"
                      placeholder="Room # (e.g. D-204)"
                      value={newRoomForm.roomNumber}
                      onChange={(e) => setNewRoomForm({ ...newRoomForm, roomNumber: e.target.value })}
                    />
                    <input
                      type="text"
                      placeholder="Room / Cabin Name"
                      value={newRoomForm.name}
                      onChange={(e) => setNewRoomForm({ ...newRoomForm, name: e.target.value })}
                      required
                    />
                    <select
                      value={newRoomForm.roomType}
                      onChange={(e) => setNewRoomForm({ ...newRoomForm, roomType: e.target.value })}
                    >
                      {Object.entries(ROOM_COLORS).map(([k, v]) => (
                        <option key={k} value={k}>{v.label}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      placeholder="Department (optional)"
                      value={newRoomForm.department}
                      onChange={(e) => setNewRoomForm({ ...newRoomForm, department: e.target.value })}
                    />
                    <div className="pm-form-row-2">
                      <input
                        type="number"
                        placeholder="SVG X"
                        value={newRoomForm.x}
                        onChange={(e) => setNewRoomForm({ ...newRoomForm, x: e.target.value })}
                      />
                      <input
                        type="number"
                        placeholder="SVG Y"
                        value={newRoomForm.y}
                        onChange={(e) => setNewRoomForm({ ...newRoomForm, y: e.target.value })}
                      />
                    </div>
                    <button
                      type="button"
                      className="pm-btn-secondary"
                      onClick={() => setPickCoordsMode(true)}
                    >
                      Pick Position on Floor SVG
                    </button>
                    <div className="pm-inline-row">
                      <button type="submit" className="pm-btn-primary" style={{ flex: 1 }}>
                        {editingRoomId ? 'Update Room' : 'Save & Link to Dijkstra Graph'}
                      </button>
                      {editingRoomId && (
                        <button
                          type="button"
                          className="pm-btn-secondary"
                          onClick={() => {
                            setEditingRoomId(null);
                            setNewRoomForm({ roomNumber: '', name: '', roomType: 'classroom', department: '', x: 240, y: 110 });
                          }}
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </form>
                )}

                {selectedFloorId && rooms.length > 0 && (
                  <div className="pm-editor-box">
                    <strong>Manage Rooms on {floor?.floorName} ({rooms.length})</strong>
                    <div className="pm-editor-room-list">
                      {rooms.map((rm) => (
                        <div key={`ed-${rm.roomId}`} className="pm-editor-room-row">
                          <span>{rm.roomNumber ? `${rm.roomNumber} · ` : ''}{rm.name}</span>
                          <div className="pm-inline-row" style={{ gap: 4 }}>
                            <button
                              type="button"
                              className="pm-btn-sm"
                              onClick={() => {
                                setEditingRoomId(rm.roomId);
                                setNewRoomForm({
                                  roomNumber: rm.roomNumber || '',
                                  name: rm.name || '',
                                  roomType: rm.roomType || 'classroom',
                                  department: rm.department || '',
                                  x: rm.x ?? 240,
                                  y: rm.y ?? 110
                                });
                              }}
                            >
                              Edit
                            </button>
                            {adminSession?.role === 'admin' && (
                              <button
                                type="button"
                                className="pm-btn-danger-xs"
                                onClick={() => handleDeleteRoom(rm)}
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                {selectedRoom ? (
                  <div className="pm-room-detail-box">
                    <span className="pm-cat-badge">{ROOM_COLORS[selectedRoom.roomType]?.label || selectedRoom.roomType}</span>
                    <h4>
                      {selectedRoom.roomNumber ? `${selectedRoom.roomNumber} — ` : ''}
                      {selectedRoom.name}
                    </h4>
                    <p className="pm-desc">{selectedRoom.description || 'Verified indoor campus space.'}</p>
                    <div className="pm-room-meta">
                      <span>Building: <b>{buildingData?.officialName}</b></span>
                      <span>Floor: <b>{floor?.floorName}</b></span>
                      <span>
                        Status:{' '}
                        {selectedRoom.provenance?.verificationStatus === 'Verified' ? (
                          <b style={{ color: '#137333' }}><CheckCircle2 size={12} /> Verified</b>
                        ) : (
                          <b style={{ color: '#b06000' }}><ShieldAlert size={12} /> {selectedRoom.provenance?.verificationStatus}</b>
                        )}
                      </span>
                      <span>Accessibility: <b>{selectedRoom.accessibility?.notes || 'Pending floor survey'}</b></span>
                    </div>
                    {selectedRoom.graphNodeId && (
                      <button
                        type="button"
                        className="pm-btn-primary"
                        onClick={() => onNavigateToRoom?.(selectedRoom, buildingData, floor)}
                      >
                        <Navigation size={15} /> Route to This Room (Dijkstra)
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="pm-room-detail-box">
                    <h4>{floor?.floorName || 'Floor Overview'}</h4>
                    <p className="pm-desc">
                      Select any room on the floor plan or list below to highlight it and calculate outdoor-to-indoor Dijkstra directions.
                    </p>
                  </div>
                )}

                <div className="pm-room-list">
                  <h5>Rooms & Access on {floor?.floorName || 'Floor'} ({rooms.length})</h5>
                  {rooms.map((rm) => (
                    <button
                      key={rm.roomId}
                      type="button"
                      className={`pm-room-list-item ${activeHighlightRoomId === rm.roomId ? 'active' : ''}`}
                      onClick={() => setSelectedRoom(rm)}
                    >
                      <div>
                        <strong>{rm.roomNumber ? `${rm.roomNumber} · ` : ''}{rm.name}</strong>
                        <small>{ROOM_COLORS[rm.roomType]?.label || rm.roomType}</small>
                      </div>
                      <span
                        className={`pm-badge pm-badge-${
                          rm.provenance?.verificationStatus === 'Verified'
                            ? 'verified'
                            : rm.provenance?.verificationStatus === 'Provisional'
                              ? 'provisional'
                              : 'estimated'
                        }`}
                      >
                        {rm.provenance?.verificationStatus === 'Provisional'
                          ? 'PROVISIONAL — NOT VERIFIED'
                          : rm.provenance?.verificationStatus || 'Estimated'}
                      </span>
                    </button>
                  ))}
                </div>

                {(floorDetail?.faculty || []).length > 0 && (
                  <div className="pm-room-list">
                    <h5>Faculty Cabins on {floor?.floorName} ({floorDetail.faculty.length})</h5>
                    {floorDetail.faculty.slice(0, 20).map((fac) => (
                      <div key={fac.facultyId} className="pm-room-list-item">
                        <div>
                          <strong>{fac.cabinNumber} · {fac.name}</strong>
                          <small>{fac.designation || fac.school}</small>
                        </div>
                        <span
                          className={`pm-badge pm-badge-${
                            fac.verificationStatus === 'Verified' ? 'verified' : 'provisional'
                          }`}
                        >
                          {fac.verificationStatus === 'Verified' ? 'Verified' : 'PROVISIONAL'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
