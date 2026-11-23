/**
 * js/ui/cad/cad-inspector-adapter.js
 *
 * Adapts native DxfEntity and CAD render primitives into structured inspector
 * panel sections for display in the viewer inspector side panel.
 */

function formatNum(n, decimals = 3) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return Number(n).toFixed(decimals);
}

function formatPoint(pt) {
  if (!pt) return '—';
  const x = formatNum(pt.x);
  const y = formatNum(pt.y);
  const z = formatNum(pt.z || 0);
  return `${x}, ${y}, ${z}`;
}

export function formatCadInspectorSections(entity, renderPrim = null) {
  if (!entity && !renderPrim) return [];

  const handle = entity?.handle || renderPrim?.sourceEntityId?.replace(/^dxf:entity:/, '') || '—';
  const type = String(entity?.type || renderPrim?.type || 'UNKNOWN').toUpperCase();
  const layer = entity?.layerId || entity?.layer || renderPrim?.layer || '0';
  const colorIndex = entity?.style?.colorIndex ?? renderPrim?.style?.colorIndex;
  const colorHex = renderPrim?.style?.colorHex || (entity?.style?.trueColor ? `#${Number(entity.style.trueColor).toString(16)}` : '—');
  const colorLabel = colorIndex != null ? `ACI ${colorIndex} (${colorHex})` : colorHex;

  const idRows = [
    { label: 'Handle', value: handle },
    { label: 'Entity Type', value: type, highlight: true },
    { label: 'Layer', value: layer },
    { label: 'Color', value: colorLabel },
  ];

  if (entity?.style?.lineType || renderPrim?.style?.lineType) {
    idRows.push({ label: 'Linetype', value: entity?.style?.lineType || renderPrim?.style?.lineType });
  }

  const sections = [
    { title: 'CAD Entity', rows: idRows },
  ];

  const geom = entity?.geometry || {};
  const geomRows = [];

  switch (type) {
    case 'LINE': {
      const start = geom.start || renderPrim?.start;
      const end = geom.end || renderPrim?.end;
      geomRows.push({ label: 'Start (X, Y, Z)', value: formatPoint(start) });
      geomRows.push({ label: 'End (X, Y, Z)', value: formatPoint(end) });
      if (start && end) {
        const dx = (end.x || 0) - (start.x || 0);
        const dy = (end.y || 0) - (start.y || 0);
        const dz = (end.z || 0) - (start.z || 0);
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        geomRows.push({ label: 'Length', value: formatNum(len) });
        const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
        geomRows.push({ label: 'Angle', value: `${formatNum(angleDeg, 2)}°` });
      }
      break;
    }

    case 'CIRCLE': {
      const center = geom.center || renderPrim?.center;
      const radius = geom.radius ?? renderPrim?.radius;
      geomRows.push({ label: 'Center (X, Y, Z)', value: formatPoint(center) });
      geomRows.push({ label: 'Radius', value: formatNum(radius) });
      if (radius != null) {
        geomRows.push({ label: 'Diameter', value: formatNum(radius * 2) });
        geomRows.push({ label: 'Circumference', value: formatNum(2 * Math.PI * radius) });
        geomRows.push({ label: 'Area', value: formatNum(Math.PI * radius * radius) });
      }
      break;
    }

    case 'ARC': {
      const center = geom.center || renderPrim?.center;
      const radius = geom.radius ?? renderPrim?.radius;
      const startAngle = geom.startAngle ?? renderPrim?.startAngle;
      const endAngle = geom.endAngle ?? renderPrim?.endAngle;
      geomRows.push({ label: 'Center (X, Y, Z)', value: formatPoint(center) });
      geomRows.push({ label: 'Radius', value: formatNum(radius) });
      geomRows.push({ label: 'Start Angle', value: `${formatNum(startAngle, 2)}°` });
      geomRows.push({ label: 'End Angle', value: `${formatNum(endAngle, 2)}°` });
      if (radius != null && startAngle != null && endAngle != null) {
        let span = endAngle - startAngle;
        if (span < 0) span += 360;
        const arcLen = (span * Math.PI / 180) * radius;
        geomRows.push({ label: 'Arc Length', value: formatNum(arcLen) });
      }
      break;
    }

    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const vertices = Array.isArray(geom.vertices) ? geom.vertices : [];
      geomRows.push({ label: 'Closed', value: geom.closed ? 'Yes' : 'No' });
      geomRows.push({ label: 'Vertices', value: String(vertices.length) });
      if (geom.elevation != null) geomRows.push({ label: 'Elevation', value: formatNum(geom.elevation) });
      break;
    }

    case 'TEXT':
    case 'MTEXT': {
      const text = entity?.attributes?.text || renderPrim?.text || entity?.attributes?.rawText || '—';
      const pos = geom.insertionPoint || geom.position || renderPrim?.position;
      const height = entity?.attributes?.height ?? geom.height ?? renderPrim?.height;
      const rotation = entity?.attributes?.rotation ?? geom.rotation ?? renderPrim?.rotation ?? 0;
      geomRows.push({ label: 'Text Content', value: text, highlight: true });
      geomRows.push({ label: 'Position', value: formatPoint(pos) });
      geomRows.push({ label: 'Height', value: formatNum(height) });
      geomRows.push({ label: 'Rotation', value: `${formatNum(rotation, 2)}°` });
      break;
    }

    case 'INSERT': {
      const blockName = entity?.attributes?.blockName || '—';
      const pos = geom.position || renderPrim?.position;
      geomRows.push({ label: 'Block Name', value: blockName, highlight: true });
      geomRows.push({ label: 'Insertion Point', value: formatPoint(pos) });
      if (geom.scale) {
        geomRows.push({ label: 'Scale', value: `${formatNum(geom.scale.x)}, ${formatNum(geom.scale.y)}, ${formatNum(geom.scale.z)}` });
      }
      if (geom.rotation != null) geomRows.push({ label: 'Rotation', value: `${formatNum(geom.rotation, 2)}°` });
      break;
    }

    default: {
      if (renderPrim?.points?.length) {
        geomRows.push({ label: 'Point Count', value: String(renderPrim.points.length) });
      }
      break;
    }
  }

  if (geomRows.length > 0) {
    sections.push({ title: 'Geometry', rows: geomRows });
  }

  return sections;
}
