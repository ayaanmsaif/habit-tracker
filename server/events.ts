import { EventEmitter } from 'node:events';
import type { ChangeEvent } from '../shared/types.ts';

const bus = new EventEmitter();
bus.setMaxListeners(100);

export function emitChange(e: ChangeEvent): void {
  bus.emit('change', e);
}

export function onChange(fn: (e: ChangeEvent) => void): () => void {
  bus.on('change', fn);
  return () => bus.off('change', fn);
}
