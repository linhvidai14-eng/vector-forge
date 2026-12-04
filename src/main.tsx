import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { PhotoEditorStudio } from './photo-editor/PhotoEditorStudio';
import './styles.css';

const params = new URLSearchParams(window.location.search);
const isStandalonePhotoStudio = params.get('studio') === 'photo';
const studioSessionId = params.get('session');

if (isStandalonePhotoStudio) {
  document.title = 'VectorForge Photo Studio — Chỉnh sửa ảnh chuyên sâu';
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isStandalonePhotoStudio ? (
      <PhotoEditorStudio standaloneMode sessionId={studioSessionId} lang="vi" />
    ) : (
      <App />
    )}
  </React.StrictMode>
);
