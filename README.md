<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/b3f73037-afbe-41d6-91fc-3cf972575986

## Run Locally

**Prerequisites:** Node.js 20.19+ or 22.12+ (Node.js 24 also works).

1. Open a terminal in this project folder.
2. Install dependencies:
   `npm install`
3. Start the development server:
   `npm run dev`
4. Open http://localhost:3000 in your browser.

No `.env.local` file or Gemini API key is required. The current app runs in the
browser; the first OCR scan downloads Tesseract's English language data, which
is then cached by the browser.

## Deploy to Netlify

This is a static Vite site. The included [netlify.toml](./netlify.toml)
configures Netlify to use Node.js 22, run `npm run build`, and publish `dist/`.
No server, Netlify Functions, environment variables, or API key are needed.

### Deploy from Git

1. Push this project to a Git provider supported by Netlify.
2. In Netlify, choose **Add new site → Import an existing project** and select
   the repository.
3. Keep the detected build settings (`npm run build` and `dist`) and deploy.

Netlify will build on each push to the connected branch.

### Manual deploy

Run `npm install` and `npm run build` locally, then drag the generated `dist`
folder into Netlify's manual deploy area. For future changes, rebuild and
upload the updated `dist` folder.
