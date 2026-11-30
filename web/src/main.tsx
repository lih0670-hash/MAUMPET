import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { copy } from './copy'
import { isPresentation, presentationOpen } from './lib/presentation'
import './index.css'

const App = lazy(() => import('./App'))
const AppUpdateNotice = lazy(() => import('./components/AppUpdateNotice'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<p className="p-6 text-muted">{copy.presentation.loading}</p>}>
      {isPresentation && !presentationOpen ? (
        <main className="mx-auto max-w-md space-y-4 px-4 py-6">
          <h1 className="text-2xl font-bold">{copy.appName}</h1>
          <p>{copy.presentation.closed}</p>
        </main>
      ) : (
        <>
          {!isPresentation && <AppUpdateNotice />}
          <App />
        </>
      )}
    </Suspense>
  </StrictMode>,
)
