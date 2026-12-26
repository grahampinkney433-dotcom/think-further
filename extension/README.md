# Alugence page check, a browser extension

Press the button on any page to see whether AI assistants can reach it, read it and quote it.

- It works in Chrome, Edge and other Chromium browsers.
- It uses the same page checks as the app (`src/lib/page-checks.ts`), worked out in the browser. Nothing about the page is sent to Alugence.
- It asks for two permissions: the tab you press the button on, and to read the text of that tab. It has no access to other tabs or to your history.
- It reads the page a second time without your sign-in, because that is what an AI crawler gets.

## Build it

```sh
npm run build:extension
```

This writes `extension/dist/alugence` and `extension/dist/alugence.zip`.

## Try it

1. Open `chrome://extensions` and switch on **Developer mode**.
2. Press **Load unpacked** and choose `extension/dist/alugence`.
3. Open a page and press the Alugence button.

`docs/NEEDS_GRAHAM.md` lists the steps to put it in the Chrome Web Store.
