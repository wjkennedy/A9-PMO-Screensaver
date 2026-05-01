import React from 'react';
import ReactDOM from 'react-dom/client';
import { view } from '@forge/bridge';
import { App } from './App';
import './styles.css';

async function boot() {
  const context = await view.getContext();
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App context={context} />
    </React.StrictMode>
  );
}

boot().catch((error) => {
  console.error('Unable to bootstrap Forge resource:', error);
});
