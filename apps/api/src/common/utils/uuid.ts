import { v7 as uuidv7 } from 'uuid';

/**
 * Generates a time-ordered UUID v7 primary key (doc 02 §11.1).
 */
export function newId(): string {
  return uuidv7();
}
