import { readR2Config, STORAGE_PREFIXES, CATEGORY_RULES } from "./r2Config.js";
import {
  StorageService,
  StorageError,
  buildObjectKey,
  sanitizeOriginalFilename,
  computeSha256
} from "./StorageService.js";

export function createStorageService(env = process.env, options = {}) {
  return new StorageService({
    config: readR2Config(env),
    ...options
  });
}

export {
  readR2Config,
  STORAGE_PREFIXES,
  CATEGORY_RULES,
  StorageService,
  StorageError,
  buildObjectKey,
  sanitizeOriginalFilename,
  computeSha256
};
