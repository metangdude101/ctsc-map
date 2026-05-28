import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { visualizer } from 'rollup-plugin-visualizer'
import { cloudflare } from "@cloudflare/vite-plugin";

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(), 
    cloudflare(),
    visualizer({
      open: false, // Automatically opens the HTML report in your browser after building
      filename: 'stats.html', // Name of the file to save
      gzipSize: true, // Shows you estimated compressed sizes
    })
  ],
  build: {
    // Set to true to generate a separate .map file
    // Set to 'inline' to append the sourcemap to the output file
    // Set to 'hidden' to generate maps but suppress comments in bundles (good for error trackers like Sentry)
    sourcemap: true ,

     rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'react-core'; // Moves react and react-dom into a single 'react-core' file
          }
        }
      }
    }
  },
  
})