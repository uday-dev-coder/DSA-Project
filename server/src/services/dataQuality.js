import {
  Building,
  Faculty,
  Floor,
  GraphNode,
  Location,
  Pathway,
  PathwayReport,
  Photo,
  Room
} from '../models/index.js';

export async function generateDataQualityReport() {
  const [
    locations,
    nodes,
    pathways,
    pendingPhotos,
    pendingReports,
    buildingsTotal,
    buildingsVerified,
    floorsTotal,
    roomsTotal,
    roomsVerified,
    facultyTotal,
    facultyVerified,
    facultyProvisional
  ] = await Promise.all([
    Location.find({}).lean(),
    GraphNode.find({}).lean(),
    Pathway.find({}).lean(),
    Photo.countDocuments({ verificationStatus: 'Pending' }),
    PathwayReport.countDocuments({ status: 'Pending' }),
    Building.countDocuments({}),
    Building.countDocuments({ 'provenance.verificationStatus': 'Verified' }),
    Floor.countDocuments({}),
    Room.countDocuments({}),
    Room.countDocuments({ 'provenance.verificationStatus': 'Verified' }),
    Faculty.countDocuments({}),
    Faculty.countDocuments({ verificationStatus: 'Verified' }),
    Faculty.countDocuments({ verificationStatus: 'Provisional' })
  ]);

  const locStats = {
    total: locations.length,
    verified: 0,
    estimated: 0,
    pendingVerification: 0,
    needsCorrection: 0,
    missingCoordinates: 0,
    conflictingRecords: 0
  };

  for (const loc of locations) {
    const st = loc.provenance?.verificationStatus || 'Pending verification';
    if (st === 'Verified') locStats.verified++;
    else if (st === 'Estimated') locStats.estimated++;
    else if (st === 'Needs correction') locStats.needsCorrection++;
    else locStats.pendingVerification++;

    if (loc.latitude == null || loc.longitude == null) {
      locStats.missingCoordinates++;
    }
    if (loc.provenance?.conflictNote) {
      locStats.conflictingRecords++;
    }
  }

  const pathStats = {
    total: pathways.length,
    verified: 0,
    pendingVerification: 0,
    open: 0,
    closedOrRestricted: 0,
    accessibilityVerified: 0
  };

  for (const pw of pathways) {
    if (pw.provenance?.verificationStatus === 'Verified') pathStats.verified++;
    else pathStats.pendingVerification++;

    if (pw.status === 'Open') pathStats.open++;
    else pathStats.closedOrRestricted++;

    if (pw.accessibility?.accessibilityVerified) pathStats.accessibilityVerified++;
  }

  return {
    generatedAt: new Date().toISOString(),
    locations: locStats,
    pathways: pathStats,
    graphNodesTotal: nodes.length,
    indoorAndDirectory: {
      buildingsTotal,
      buildingsVerified,
      floorsTotal,
      roomsTotal,
      roomsVerified,
      facultyTotal,
      facultyVerified,
      facultyProvisional
    },
    moderationQueue: {
      pendingPhotos,
      pendingReports
    }
  };
}

export function exportAsGeoJSON(nodes, pathways, locations = []) {
  const features = [];

  for (const n of nodes) {
    features.push({
      type: 'Feature',
      properties: {
        featureType: 'graph_node',
        nodeId: n.nodeId,
        name: n.name,
        nodeType: n.type,
        verificationStatus: n.provenance?.verificationStatus,
        source: n.provenance?.source
      },
      geometry: {
        type: 'Point',
        coordinates: [n.longitude, n.latitude]
      }
    });
  }

  for (const pw of pathways) {
    features.push({
      type: 'Feature',
      properties: {
        featureType: 'pathway',
        edgeId: pw.edgeId,
        fromNode: pw.fromNode,
        toNode: pw.toNode,
        distanceMeters: pw.distanceMeters,
        status: pw.status,
        congestion: pw.congestion,
        verificationStatus: pw.provenance?.verificationStatus,
        source: pw.provenance?.source
      },
      geometry: {
        type: 'LineString',
        coordinates: pw.geometry.map(([lat, lon]) => [lon, lat])
      }
    });
  }

  for (const loc of locations) {
    if (loc.latitude == null || loc.longitude == null) continue;
    features.push({
      type: 'Feature',
      properties: {
        featureType: 'campus_location',
        locationId: loc.locationId,
        name: loc.officialName,
        category: loc.category,
        verificationStatus: loc.provenance?.verificationStatus,
        source: loc.provenance?.source
      },
      geometry: {
        type: 'Point',
        coordinates: [loc.longitude, loc.latitude]
      }
    });
  }

  return {
    type: 'FeatureCollection',
    exportedAt: new Date().toISOString(),
    features
  };
}

export function exportAsCSV(nodes, pathways) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['record_type,id,name_or_from,category_or_to,latitude_or_distance,longitude_or_status,verification_status,source'];

  for (const n of nodes) {
    lines.push([
      'node',
      esc(n.nodeId),
      esc(n.name),
      esc(n.type),
      n.latitude,
      n.longitude,
      esc(n.provenance?.verificationStatus),
      esc(n.provenance?.source)
    ].join(','));
  }

  for (const pw of pathways) {
    lines.push([
      'pathway',
      esc(pw.edgeId),
      esc(pw.fromNode),
      esc(pw.toNode),
      pw.distanceMeters,
      esc(pw.status),
      esc(pw.provenance?.verificationStatus),
      esc(pw.provenance?.source)
    ].join(','));
  }

  return lines.join('\n');
}
