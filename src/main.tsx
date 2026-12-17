import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import 'mapbox-gl/dist/mapbox-gl.css'
import 'material-symbols/outlined.css'
import './index.css'
import App from './App'

//on the phone, tapping a suggestion under a search field leaves the keyboard up until the tap has
//done its job (keyboardShouldPersistTaps). in a browser the field loses focus on mouse down, before
//the click lands, and screens that hide their suggestions on blur pulled the list out from under
//the pointer. stopping the focus change on a button press keeps the field focused until the
//button's own handler runs, which dismisses the keyboard itself where it needs to
document.addEventListener('mousedown', (e) => {
  const active = document.activeElement
  if (!(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) return
  const target = e.target as HTMLElement | null
  if (target?.closest('[role="button"], [role="link"], [role="tab"]') && !target.closest('input, textarea')) {
    e.preventDefault()
  }
}, true)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
