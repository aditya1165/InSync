// The volume-marker boot check (PC §4.11, HA-14; plan §7.1): in production the app refuses to start
// unless the persistent volume is mounted, shown by a marker file the operator creates once.
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const VOLUME_MARKER = '.volume-marker';

export function volumeMarkerPresent(dataDir: string): boolean {
  const marker = join(dataDir, VOLUME_MARKER);
  return existsSync(marker) && lstatSync(marker).isFile();
}

export function databaseOnVolume(dataDir: string, configuredPath?: string): string {
  const volume = realpathSync(dataDir);
  const requested = resolve(configuredPath ?? join(volume, 'caac.sqlite'));
  const parent = realpathSync(dirname(requested));
  const stat = lstatSync(requested, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new Error('DATABASE_FILE must be a file on the checked volume.');
  const location = join(parent, basename(requested));
  const fromVolume = relative(volume, location);
  if (fromVolume === '' || fromVolume === '..' || fromVolume.startsWith('..' + sep) || isAbsolute(fromVolume)) {
    throw new Error('DATABASE_FILE must be on the checked data volume.');
  }
  return location;
}

export function assertVolumeMarker(dataDir: string): void {
  if (!volumeMarkerPresent(dataDir)) {
    throw new Error(`The data volume is not mounted: ${join(dataDir, VOLUME_MARKER)} is missing. Refusing to start (PC §4.11).`);
  }
}
