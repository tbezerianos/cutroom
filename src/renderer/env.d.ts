import type { CutroomApi } from '@shared/types/ipc';

declare global {
  interface Window {
    api: CutroomApi;
  }
}

export {};
