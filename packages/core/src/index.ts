export const CORE_VERSION = '0.0.0';

export function coreVersion(): string {
  return CORE_VERSION;
}

export * from './features';
export * from './version';
export * from './schemas/common';
export * from './schemas/assessment';
export * from './schemas/catalog';
export * from './schemas/guided';
export * from './catalog/loaders';
export * from './catalog/integrity';
export * from './types';
export * from './extract';
export * from './links';
export * from './rules';
export * from './score';
export * from './ai';
export * from './recommend';
export * from './claims';
export * from './analyze';
