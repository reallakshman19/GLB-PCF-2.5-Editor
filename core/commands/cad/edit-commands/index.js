/**
 * core/commands/cad/edit-commands/index.js
 *
 * Export registry for Phase 6 high-ROI editing commands.
 */

export {
  TrimEntitiesCommand,
  ExtendEntitiesCommand,
} from './trim-extend-commands.js';

export {
  FilletCommand,
  ChamferCommand,
  OffsetCommand,
} from './fillet-offset-commands.js';

export {
  ExplodeCommand,
  JoinCommand,
} from './explode-join-commands.js';

export {
  BreakEntityCommand,
} from './break-command.js';

export {
  AutoTeeCommand,
} from './auto-tee-command.js';

export {
  AutoBendPolylineCommand,
} from './auto-bend-polyline-command.js';

export {
  MirrorEntitiesCommand,
} from './mirror-command.js';

export {
  EditGeometryCommand,
} from './edit-geometry-command.js';

export {
  MatchPropertiesCommand,
  extractMatchStylePayload,
} from './match-properties-command.js';

export {
  ArrayEntitiesCommand,
} from './array-command.js';

export {
  CreateBlockCommand,
} from './create-block-command.js';

export {
  ConvertOcrToNativeCommand,
} from './convert-ocr-native-command.js';
