# EditTxt AI

EditTxt AI is a browser-based image text editor for detecting, replacing, and
removing text in images. It combines OCR with editable text styling and
background reconstruction, then exports the result at the source image's
resolution.

## Features

- Upload PNG, JPEG, or WebP images, or try the included GPS photo sample.
- Detect text regions with English OCR, then review and edit the detected text.
- Create and resize text regions manually when OCR misses an area.
- Adjust typography and text styling, and preview edits against the original.
- Reconstruct the background where original text is removed.
- Undo and redo edits, then export as PNG or JPEG.

Image editing and OCR run in the browser. The first OCR scan downloads
Tesseract's English language data, which the browser can cache for later use.
No Gemini API key, server, or application environment variables are required.

## Technology

- React 19 and TypeScript
- Vite 8
- Tesseract.js for OCR
- Tailwind CSS 4
- Lucide React icons

## Run locally

**Prerequisite:** Node.js 22.12 or later.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

To create a production build locally:

```bash
npm run build
npm run preview
```

The production files are generated in `dist/`. Run `npm run lint` to check
TypeScript types.

## Deploy to Netlify

The repository includes a `netlify.toml` configured to run `npm run build`,
publish `dist/`, and use Node.js 22.

### Deploy from Git

1. Push the repository to GitHub (or another Git provider supported by Netlify).
2. In Netlify, select **Add new site → Import an existing project** and connect
   the repository.
3. Use the build command `npm run build` and publish directory `dist` if
   Netlify does not detect the included configuration.
4. Deploy. Netlify can build and publish future commits from the connected
   branch automatically.

No environment variables or server-side functions are needed for deployment.
For a manual deploy, run `npm install` and `npm run build`, then upload the
generated `dist/` directory to Netlify.
