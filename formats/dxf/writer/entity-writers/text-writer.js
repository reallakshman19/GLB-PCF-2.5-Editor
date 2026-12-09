import { pushTag, fmtNum, writeCommonEntityTags } from './writer-utils.js';

export const TextWriter = {
  type: 'TEXT',
  write(entity, lines) {
    pushTag(lines, 0, 'TEXT');
    writeCommonEntityTags(entity, lines);

    const ip = entity.geometry?.insertionPoint || { x: 0, y: 0, z: 0 };
    pushTag(lines, 10, fmtNum(ip.x));
    pushTag(lines, 20, fmtNum(ip.y));
    pushTag(lines, 30, fmtNum(ip.z));

    const height = entity.attributes?.height ?? 2.5;
    pushTag(lines, 40, fmtNum(height));

    const text = String(entity.attributes?.text ?? '').replace(/\r?\n/g, ' ').replace(/\0/g, '');
    pushTag(lines, 1, text);

    if (entity.attributes?.rotation) {
      pushTag(lines, 50, fmtNum(entity.attributes.rotation));
    }
    if (entity.attributes?.widthFactor != null && entity.attributes.widthFactor !== 1.0) {
      pushTag(lines, 41, fmtNum(entity.attributes.widthFactor));
    }
    if (entity.attributes?.obliqueAngle) {
      pushTag(lines, 51, fmtNum(entity.attributes.obliqueAngle));
    }
    if (entity.attributes?.styleName) {
      pushTag(lines, 7, entity.attributes.styleName);
    }
    if (entity.attributes?.textGenFlags) {
      pushTag(lines, 71, entity.attributes.textGenFlags);
    }
    if (entity.attributes?.horizJust) {
      pushTag(lines, 72, entity.attributes.horizJust);
    }
    if (entity.attributes?.vertJust) {
      pushTag(lines, 73, entity.attributes.vertJust);
    }

    const ap = entity.geometry?.alignmentPoint;
    if (ap) {
      pushTag(lines, 11, fmtNum(ap.x));
      pushTag(lines, 21, fmtNum(ap.y));
      pushTag(lines, 31, fmtNum(ap.z));
    }
  },
};

export const MtextWriter = {
  type: 'MTEXT',
  write(entity, lines) {
    pushTag(lines, 0, 'MTEXT');
    writeCommonEntityTags(entity, lines);

    const ip = entity.geometry?.insertionPoint || { x: 0, y: 0, z: 0 };
    pushTag(lines, 10, fmtNum(ip.x));
    pushTag(lines, 20, fmtNum(ip.y));
    pushTag(lines, 30, fmtNum(ip.z));

    const height = entity.attributes?.height ?? 2.5;
    pushTag(lines, 40, fmtNum(height));

    const rectWidth = entity.attributes?.rectWidth ?? entity.attributes?.width;
    if (rectWidth) {
      pushTag(lines, 41, fmtNum(rectWidth));
    }
    if (entity.attributes?.attachmentPoint) {
      pushTag(lines, 71, entity.attributes.attachmentPoint);
    }
    if (entity.attributes?.drawingDir) {
      pushTag(lines, 72, entity.attributes.drawingDir);
    }

    const text = String(entity.attributes?.text ?? '').replace(/\r?\n/g, '\\P').replace(/\0/g, '');
    const chars=Array.from(text);
    while(chars.length>250)pushTag(lines,3,chars.splice(0,250).join(''));
    pushTag(lines,1,chars.join(''));

    if (entity.attributes?.styleName) {
      pushTag(lines, 7, entity.attributes.styleName);
    }
    // Direction vector is the unambiguous native MTEXT WCS orientation.
    // Write it when authored, rather than reinterpreting degrees as radians.
    const dir=entity.geometry?.directionVector;
    if(dir&&[dir.x,dir.y,dir.z??0].every(Number.isFinite)&&Math.hypot(dir.x,dir.y,dir.z??0)>0){
      pushTag(lines,11,fmtNum(dir.x));pushTag(lines,21,fmtNum(dir.y));pushTag(lines,31,fmtNum(dir.z??0));
    }else if(entity.attributes?.rotation){
      pushTag(lines,50,fmtNum(entity.attributes.rotation));
    }
  },
};
