import '@fontsource-variable/archivo'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Porta } from './Porta'
import './estilo.css'

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <Porta />
  </StrictMode>,
)
