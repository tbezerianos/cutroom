import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import { App } from './App';
import { registerAppActions } from './services/appActions';
import { registerTimelineActions } from './services/timelineActions';
import { usePlaybackStore } from './stores/playbackStore';
import { playbackEngine } from './playback/PlaybackEngine';
import { history, projectActions, useProjectStore } from './stores/projectStore';
import { useUiStore } from './stores/uiStore';
import { runAction } from './actions';
import { autosaveNow } from './services/projectLifecycle';

registerAppActions();
registerTimelineActions();
playbackEngine.init();

// Inspection handle for E2E tests and devtools (renderer-only state, no extra privileges).
Object.assign(window, {
  __cutroom: {
    projectStore: useProjectStore,
    uiStore: useUiStore,
    history,
    runAction,
    autosaveNow,
    playbackStore: usePlaybackStore,
    playbackEngine,
    projectActions,
  },
});

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
