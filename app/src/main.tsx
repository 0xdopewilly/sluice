import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/rajdhani/latin-500.css'
import '@fontsource/rajdhani/latin-600.css'
import '@fontsource/rajdhani/latin-700.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import './theme.css'
import './index.css'
import './styles/base.css'
import { initTheme } from './theme.ts'
import App from './App.tsx'
import { startMetal } from './fx/metal';
import { warmPages } from './pages/load';
import { watchExplorer } from './links';
import { startCount } from './count';
import { tidyLink } from './site';

initTheme()
tidyLink()   // first, so every screen and the visit counter see the same address
startCount()

startMetal();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
warmPages()
watchExplorer()
