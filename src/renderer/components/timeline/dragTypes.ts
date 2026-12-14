/** DataTransfer type for media dragged from the library onto the timeline (TL-02). */
export const MEDIA_DRAG_TYPE = 'application/x-cutroom-media';

/** Ids of the media currently being dragged (dataTransfer data is unreadable during dragover). */
export const currentMediaDrag: { ids: string[] } = { ids: [] };
