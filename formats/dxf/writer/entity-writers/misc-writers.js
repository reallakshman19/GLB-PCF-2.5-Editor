import { pushTag, fmtNum, writeCommonEntityTags } from './writer-utils.js';

export const SplineWriter = {
  type: 'SPLINE',
  write(entity, lines) {
    pushTag(lines, 0, 'SPLINE');
    writeCommonEntityTags(entity, lines);

    const degree = entity.geometry?.degree ?? 3;
    pushTag(lines, 71, degree);

    const flags = entity.attributes?.flags ?? 0;
    pushTag(lines, 70, flags);

    const knots = entity.geometry?.knots || [];
    pushTag(lines, 72, knots.length);

    const cp = entity.geometry?.controlPoints || [];
    pushTag(lines, 73, cp.length);

    const fp = entity.geometry?.fitPoints || [];
    pushTag(lines, 74, fp.length);

    for (const k of knots) {
      pushTag(lines, 40, String(k));
    }
    for(const w of entity.geometry?.weights || [])pushTag(lines,41,String(w));
    for (const p of cp) {
      pushTag(lines, 10, String(p.x ?? 0));
      pushTag(lines, 20, String(p.y ?? 0));
      pushTag(lines, 30, String(p.z ?? 0));
    }
    for (const p of fp) {
      pushTag(lines, 11, String(p.x ?? 0));
      pushTag(lines, 21, String(p.y ?? 0));
      pushTag(lines, 31, String(p.z ?? 0));
    }
  },
};

export const EllipseWriter = {
  type: 'ELLIPSE',
  write(entity, lines) {
    pushTag(lines, 0, 'ELLIPSE');
    writeCommonEntityTags(entity, lines);

    const c = entity.geometry?.center || { x: 0, y: 0, z: 0 };
    pushTag(lines, 10, String(c.x ?? 0));
    pushTag(lines, 20, String(c.y ?? 0));
    pushTag(lines, 30, String(c.z ?? 0));

    const m = entity.geometry?.majorAxis || { x: 1, y: 0, z: 0 };
    pushTag(lines, 11, String(m.x ?? 0));
    pushTag(lines, 21, String(m.y ?? 0));
    pushTag(lines, 31, String(m.z ?? 0));

    pushTag(lines, 40, String(entity.geometry?.ratio ?? 1.0));
    pushTag(lines, 41, String(entity.geometry?.startParam ?? 0));
    pushTag(lines, 42, String(entity.geometry?.endParam ?? (Math.PI * 2)));
  },
};

export const SolidWriter = {
  type: 'SOLID',
  write(entity, lines) {
    pushTag(lines, 0, 'SOLID');
    writeCommonEntityTags(entity, lines);

    const pts = entity.geometry?.points || [];
    for (let i = 0; i < 4; i++) {
      const p = pts[i] || { x: 0, y: 0, z: 0 };
      pushTag(lines, 10 + i, fmtNum(p.x));
      pushTag(lines, 20 + i, fmtNum(p.y));
      pushTag(lines, 30 + i, fmtNum(p.z));
    }
  },
};

export const PointWriter = {
  type: 'POINT',
  write(entity, lines) {
    pushTag(lines, 0, 'POINT');
    writeCommonEntityTags(entity, lines);

    const p = entity.geometry?.point || { x: 0, y: 0, z: 0 };
    pushTag(lines, 10, fmtNum(p.x));
    pushTag(lines, 20, fmtNum(p.y));
    pushTag(lines, 30, fmtNum(p.z));
  },
};

export const LeaderWriter = {
  type: 'LEADER',
  write(entity, lines) {
    pushTag(lines, 0, 'LEADER');
    writeCommonEntityTags(entity, lines);

    const verts = entity.geometry?.vertices || [];
    pushTag(lines, 76, verts.length);
    for (const v of verts) {
      pushTag(lines, 10, fmtNum(v.x));
      pushTag(lines, 20, fmtNum(v.y));
      pushTag(lines, 30, fmtNum(v.z));
    }
  },
};

export const DimensionWriter = {
  type: 'DIMENSION',
  write(entity, lines) {
    pushTag(lines, 0, 'DIMENSION');
    writeCommonEntityTags(entity, lines);

    if (entity.attributes?.blockName) {
      pushTag(lines, 2, entity.attributes.blockName);
    }
    if (entity.attributes?.dimType != null) {
      pushTag(lines, 70, entity.attributes.dimType);
    }
    if (entity.attributes?.text != null) {
      pushTag(lines, 1, entity.attributes.text);
    }

    const dp = entity.geometry?.defPoints || {};
    for (const [key, codeOffset] of [['p10', 0], ['p11', 1], ['p13', 3], ['p14', 4]]) {
      const pt = dp[key];
      if (pt) {
        pushTag(lines, 10 + codeOffset, fmtNum(pt.x));
        pushTag(lines, 20 + codeOffset, fmtNum(pt.y));
        pushTag(lines, 30 + codeOffset, fmtNum(pt.z));
      }
    }
  },
};

export const HatchWriter = {
  type: 'HATCH',
  write(entity, lines) {
    pushTag(lines, 0, 'HATCH');
    writeCommonEntityTags(entity, lines);

    const elev = Number(entity.geometry?.elevation) || 0;
    pushTag(lines, 10, '0');
    pushTag(lines, 20, '0');
    pushTag(lines, 30, fmtNum(elev));
    pushTag(lines, 210, '0');
    pushTag(lines, 220, '0');
    pushTag(lines, 230, '1');

    const attrs = entity.attributes || {};
    const isSolid = Boolean(attrs.isSolid);
    pushTag(lines, 2, String(attrs.patternName || (isSolid ? 'SOLID' : 'ANSI31')));
    pushTag(lines, 70, isSolid ? 1 : 0);
    pushTag(lines, 71, 0);

    const boundaries = (entity.geometry?.boundaries || []).filter((b) => Array.isArray(b?.points) && b.points.length >= 2);
    pushTag(lines, 91, boundaries.length);
    for (const b of boundaries) {
      pushTag(lines, 92, 2);
      pushTag(lines, 72, 0);
      pushTag(lines, 73, 1);
      pushTag(lines, 93, b.points.length);
      for (const p of b.points) {
        pushTag(lines, 10, fmtNum(p.x));
        pushTag(lines, 20, fmtNum(p.y));
      }
      pushTag(lines, 97, 0);
    }

    pushTag(lines, 75, 0);
    pushTag(lines, 76, 1);
    if (!isSolid) {
      pushTag(lines, 52, fmtNum(attrs.angle ?? 45));
      pushTag(lines, 41, fmtNum(attrs.scale ?? 1));
      pushTag(lines, 77, 0);
      pushTag(lines, 78, 0);
    }
    pushTag(lines, 98, 1);
    pushTag(lines, 10, '0');
    pushTag(lines, 20, '0');
  },
};
