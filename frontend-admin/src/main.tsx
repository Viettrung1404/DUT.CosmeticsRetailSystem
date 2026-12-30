import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import 'antd/dist/reset.css'
import 'bootstrap/dist/css/bootstrap.min.css'
import './index.css'
import App from './App'
import { AuthProvider } from './contexts/AuthContext'
import { UiPrefsProvider } from './theme/UiPrefs'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UiPrefsProvider>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </UiPrefsProvider>
  </StrictMode>,
)
