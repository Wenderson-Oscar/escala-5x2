import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Em desenvolvimento, a página roda aqui e a API no servidor Python (uv run escala).
export default defineConfig({
  plugins: [react()],
  server: { port: 5253, proxy: { '/api': 'http://127.0.0.1:5252' } },
})
