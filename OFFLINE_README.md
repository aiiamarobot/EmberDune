# Playing & Sharing Emberdune Chronicles Offline

Opening the source `index.html` directly fails because browsers cannot run unbundled TypeScript/JSX files or load external ES modules over `file://`. Use either option below after downloading the project:

## Option 1: Standalone Offline HTML (Browser, Zero Setup)
1. Double-click `build-offline.bat` (or run `npm install && npm run build:offline` in a terminal).
2. Open `dist-offline/EmberduneChronicles.html` directly in any browser—all code and styles are bundled into one self-contained file.

## Option 2: Portable Windows `.exe` (Best for Sharing with Friends)
1. Double-click `build-exe.bat` (or run `npm install && npm run build:exe` in a terminal).
2. Share the generated `desktop/release/Emberdune Chronicles.exe` file—friends can double-click it with no Node.js or installation required.
